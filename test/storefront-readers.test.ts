import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AbeBooksMarketplace, pageListings, searchUrl as abeUrl } from '../src/marketplaces/abebooks.js';
import { KslMarketplace, jsonAfter, listingIdFrom, searchUrl as kslUrl, streamedText } from '../src/marketplaces/ksl.js';
import { politeFetch } from '../src/marketplaces/base.js';
import { OfferUpMarketplace, searchUrl as offerupUrl } from '../src/marketplaces/offerup.js';
import { ShopifyMarketplace, listingRef, storeHosts } from '../src/marketplaces/shopify.js';
import { ShopMarketplace, catalogQuery } from '../src/marketplaces/shop.js';
import { ThriftBooksMarketplace } from '../src/marketplaces/thriftbooks.js';

// Shapes below are trimmed from real pages and replies.

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

const html = (body: string, status = 200) => new Response(body, { status });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('politeFetch', () => {
  it('spaces requests to one host and lets other hosts through', async () => {
    vi.stubEnv('REQUEST_GAP_MS', '500');
    vi.useFakeTimers();
    fetchMock.mockImplementation(async () => html('ok'));

    const calls = [politeFetch('https://spaced.example/1'), politeFetch('https://spaced.example/2'), politeFetch('https://other.example/1')];
    await vi.advanceTimersByTimeAsync(499);
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual(['https://spaced.example/1', 'https://other.example/1']);

    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await Promise.all(calls);
    vi.useRealTimers();
  });

  it('makes a throttling host wait twice as long each time, and clears once it answers', async () => {
    vi.stubEnv('REQUEST_BACKOFF_MS', '1000');
    vi.useFakeTimers();
    fetchMock.mockImplementation(async () => html('ok'));
    // Replies in the order the requests go out: busy, calm, then busy again once its wait is over.
    fetchMock.mockResolvedValueOnce(html('slow down', 429)).mockResolvedValueOnce(html('ok')).mockResolvedValueOnce(html('slow down', 503));
    const sent = () => fetchMock.mock.calls.map((call) => String(call[0]));

    await politeFetch('https://busy.example/1');
    const second = politeFetch('https://busy.example/2');
    await politeFetch('https://calm.example/1');
    await vi.advanceTimersByTimeAsync(999);
    expect(sent()).toEqual(['https://busy.example/1', 'https://calm.example/1']);
    await vi.advanceTimersByTimeAsync(1);
    expect((await second).status).toBe(503);

    const third = politeFetch('https://busy.example/3');
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect((await third).status).toBe(200);

    await politeFetch('https://busy.example/4');
    expect(fetchMock).toHaveBeenCalledTimes(5);
    vi.useRealTimers();
  });

  it('refuses at once while a host asks for a long wait', async () => {
    vi.stubEnv('REQUEST_BACKOFF_MS', '1000');
    fetchMock.mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '30' } }));

    await politeFetch('https://closed.example/1');
    await expect(politeFetch('https://closed.example/2')).rejects.toThrow('closed.example is limiting requests from this client; try again in 30 seconds');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('OfferUp', () => {
  const tile = (listingId: string, price: string | null, title = 'RTX 3080') => ({
    tileType: 'LISTING',
    listing: { listingId, title, price, locationName: 'Denver, CO', conditionText: null, image: { url: 'https://images.offerup.com/a.jpg' } },
  });
  const page = (tiles: unknown[]) =>
    html(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { searchFeedResponse: { looseTiles: tiles } } } })}</script>`);

  it('reads listing tiles, skips ads and honors limit', async () => {
    fetchMock.mockResolvedValueOnce(page([{ tileType: 'AD_3P_GOOGLE_DISPLAY' }, tile('abc-1', '575'), tile('abc-2', '0'), tile('abc-3', null), tile('abc-4', '1')]));

    const result = await new OfferUpMarketplace().search({ query: 'rtx 3080', limit: 3 });

    expect(result.success).toBe(true);
    expect(result.note).toBeUndefined();
    expect(result.listings.map((l) => [l.id, l.price, l.priceNumeric])).toEqual([
      ['abc-1', '$575.00', 575],
      ['abc-2', 'Free', 0],
      ['abc-3', 'Price not listed', undefined],
    ]);
    expect(result.listings[0]).toMatchObject({ url: 'https://offerup.com/item/detail/abc-1', location: 'Denver, CO', marketplace: 'offerup' });
    expect(fetchMock.mock.calls[0][1].headers['User-Agent']).toMatch(/^secondhand-mcp\//);
  });

  it('says so when a location was asked for, since OfferUp picks the area itself', async () => {
    fetchMock.mockResolvedValueOnce(page([tile('abc-1', '575')]));
    const result = await new OfferUpMarketplace().search({ query: 'rtx', location: 'Provo, UT' });
    expect(result.note).toContain('ignored the location');
  });

  it('maps filters onto the search URL', () => {
    const url = offerupUrl({ query: 'rtx 3080', minPrice: 300, maxPrice: 900, radius: 10, condition: 'new', sort: 'price_low_to_high' });
    expect(url.search).toBe('?q=rtx+3080&price_min=300&price_max=900&distance=10&condition=NEW&sort=price');
    expect(offerupUrl({ query: 'x', condition: 'used', sort: 'relevance' }).search).toBe('?q=x');
  });

  it.each([
    ['a refusal', () => html('no', 403), '403'],
    ['a page without data', () => html('<html></html>'), 'unexpected search page'],
  ])('reports %s as a failure', async (_name, response, message) => {
    fetchMock.mockResolvedValueOnce(response());
    const result = await new OfferUpMarketplace().search({ query: 'x' });
    expect(result.success).toBe(false);
    expect(result.error).toContain(message);
  });
});

describe('KSL Classifieds', () => {
  const row = { id: 82671837, title: 'MSI RTX 3080 "Gaming X"', price: 400, location: { city: 'Tooele', state: 'UT' }, primaryImage: { url: 'https://image.ksldigital.com/a.jpg?filter=marketplace/400x300_cropped' } };
  /** A page streams its data as script-string chunks, the way the real site does. */
  const stream = (payload: string) => html(`<script>self.__next_f.push([1,${JSON.stringify(payload)}])</script>`);

  it('reads the streamed results and the total', async () => {
    fetchMock.mockResolvedValueOnce(stream(`55:["$","$L57",null,{"initialState":{"results":[[${JSON.stringify(row)},{"id":"bad"}]],"pageInfo":[{"hasNextPage":false,"total":4}]}}]`));

    const result = await new KslMarketplace().search({ query: 'rtx 3080' });

    expect(result).toMatchObject({ success: true, totalFound: 4 });
    expect(result.listings).toHaveLength(1);
    expect(result.listings[0]).toMatchObject({
      id: '82671837',
      title: 'MSI RTX 3080 "Gaming X"',
      price: '$400.00',
      location: 'Tooele, UT',
      url: 'https://classifieds.ksl.com/listing/82671837',
      images: ['https://image.ksldigital.com/a.jpg'],
    });
  });

  it('treats an empty result list as no matches and a page without one as a failure', async () => {
    fetchMock.mockResolvedValueOnce(stream('{"results":[],"pageInfo":[{"total":0}]}'));
    expect(await new KslMarketplace().search({ query: 'zz' })).toMatchObject({ success: true, listings: [], totalFound: 0 });

    fetchMock.mockResolvedValueOnce(html('<html></html>'));
    expect((await new KslMarketplace().search({ query: 'zz' })).error).toContain('unexpected search page');
  });

  it('builds path-style filters and keeps wanted ads out', () => {
    expect(kslUrl({ query: 'rtx 3080', minPrice: 300, maxPrice: 900, condition: 'new', sort: 'price_high_to_low' })).toBe(
      'https://classifieds.ksl.com/search/keyword/rtx%203080/marketType/Sale/priceFrom/300/priceTo/900/newUsed/New/sort/3'
    );
  });

  it('reads the listing that carries the asked-for id, not another one on the page', async () => {
    const other = { id: 1, title: 'Other' };
    const wanted = { id: 82671837, title: 'MSI RTX 3080', price: 400, status: 'Active', archived: false, condition: 'UsedGood', displayAt: 1797268921, description: ' Works great. ', location: { city: 'Tooele', state: 'UT' }, contact: { contactName: 'Sam' }, photos: [{ url: 'https://image.ksldigital.com/a.jpg' }, { url: 'https://image.ksldigital.com/b.jpg' }] };
    fetchMock.mockImplementation(async () => stream(`1:{"listing":${JSON.stringify(other)}}\n2:{"listing":${JSON.stringify(wanted)}}\n3:{"listing":{"id":82671837,"photos":"$2:listing:photos"}}`));

    const details = await new KslMarketplace().getListingDetails('https://classifieds.ksl.com/listing/82671837');

    expect(details).toMatchObject({ id: '82671837', title: 'MSI RTX 3080', price: '$400.00', condition: 'Used Good', availability: 'available', seller: 'Sam', description: 'Works great.', listedAt: '2026-12-14T17:22:01.000Z' });
    expect(details.images).toHaveLength(2);
    await expect(new KslMarketplace().getListingDetails('5')).rejects.toThrow('not found');
    await expect(new KslMarketplace().getListingDetails('https://example.com/listing/5')).rejects.toThrow('listing IDs are numbers');
  });

  it('parses helpers', () => {
    expect(streamedText('<script>self.__next_f.push([1,"a\\"b"])</script><script>self.__next_f.push([1,"c"])</script>')).toBe('a"bc');
    expect(jsonAfter('x "k":{"a":"}]","b":[1,{"c":2}]} tail', '"k":')).toEqual({ a: '}]', b: [1, { c: 2 }] });
    expect(jsonAfter('x "k":{"a":', '"k":')).toBeUndefined();
    expect(jsonAfter('nothing', '"k":')).toBeUndefined();
    expect(listingIdFrom('82671837')).toBe('82671837');
    expect(listingIdFrom('https://classifieds.ksl.com/search/keyword/1')).toBeUndefined();
  });
});

describe('AbeBooks', () => {
  const book = (sku: string, price: number, name = 'Dune') => ({
    '@type': 'ListItem',
    item: {
      '@type': 'Book', name, isbn: '9780441013593', bookFormat: 'https://schema.org/Paperback',
      author: { name: 'Herbert, Frank' }, publisher: { name: 'Ace' },
      image: 'https://pictures.abebooks.com/isbn/9780441013593-us._SL300_.jpg',
      url: `https://www.abebooks.com/Dune/${sku}/bd`,
      offers: { price, priceCurrency: 'USD', itemCondition: 'https://schema.org/UsedCondition', sku, seller: { name: 'eCampus' } },
    },
  });
  const aside = (index: number, condition: string, shipping: string) =>
    `<p data-test-id="listing-book-condition-${index}"><span class="hidden">Condition: ${condition}</span><span aria-hidden="true" data-test-id="listing-condition">${condition}</span></p>` +
    `<span class="x" data-test-id="item-shipping-price-${index}"><span class="t">${shipping}</span></span>`;
  const page = (items: unknown[], extra = '') =>
    `<form action="/servlet/SearchResults"></form><script type="application/ld+json">{"@type":"Organization"}</script>` +
    `<script type="application/ld+json">${JSON.stringify({ '@type': 'ItemList', itemListElement: items })}</script>${extra}`;

  it('joins the embedded list with the grade and shipping shown beside each result', () => {
    const listings = pageListings(page([book('111', 5.5), book('222', 4.54), book('333', 9)], aside(0, 'Used - Very good', 'US$ 3.99 shipping') + aside(1, 'Used - Good', 'Free shipping')))!;

    expect(listings[0]).toMatchObject({ id: '111', price: '$5.50', condition: 'Used - Very good', shipping: '$3.99', total: '$9.49', seller: 'eCampus', description: 'by Herbert, Frank · Ace · Paperback · ISBN 9780441013593' });
    expect(listings[1]).toMatchObject({ shipping: 'Free', total: '$4.54' });
    // With nothing shown beside it, the list's own new-or-used answer stands and no shipping is claimed.
    expect(listings[2]).toMatchObject({ condition: 'Used' });
    expect(listings[2].shipping).toBeUndefined();
  });

  it('drops results a few cents outside the asked-for bounds', async () => {
    fetchMock.mockResolvedValueOnce(html(page([book('111', 19.99), book('222', 20), book('333', 50.01)])));
    const result = await new AbeBooksMarketplace().search({ query: 'dune', minPrice: 20, maxPrice: 50 });
    expect(result.listings.map((l) => l.id)).toEqual(['222']);
  });

  it('pages by offset until a short page', async () => {
    const full = Array.from({ length: 30 }, (_, i) => book(String(1000 + i), 5));
    fetchMock.mockResolvedValueOnce(html(page(full))).mockResolvedValueOnce(html(page([book('2000', 5)])));

    const result = await new AbeBooksMarketplace().search({ query: 'dune', limit: 60 });

    expect(result.listings).toHaveLength(31);
    expect(String(fetchMock.mock.calls[1][0])).toContain('bsi=30');
  });

  it('maps filters onto the search URL', () => {
    expect(abeUrl({ query: 'dune herbert', minPrice: 20, maxPrice: 50, sort: 'price_low_to_high', condition: 'used' }, 0).search).toBe(
      '?kn=dune+herbert&ds=30&prl=20&prh=50&sortby=2&n=100121503'
    );
  });

  it('tells no matches apart from a challenge page', async () => {
    fetchMock.mockResolvedValueOnce(html('<form action="/servlet/SearchResults"></form>'));
    expect(await new AbeBooksMarketplace().search({ query: 'zz' })).toMatchObject({ success: true, listings: [] });

    fetchMock.mockResolvedValueOnce(html('<html>checking</html>', 202));
    const challenged = await new AbeBooksMarketplace().search({ query: 'zz' });
    expect(challenged.success).toBe(false);
    expect(challenged.error).toContain('try again later');
  });
});

describe('Shopify stores', () => {
  const product = (handle: string, price: string, available = true) => ({ handle, title: `Bag ${handle}`, price, available, image: '//cdn.shopify.com/a.jpg', vendor: 'Topeak' });
  const reply = (products: unknown[]) => json({ resources: { results: { products } } });

  it('reads store hostnames from a setting and drops anything else', () => {
    expect(storeHosts(' https://Shop.Example.com/collections/all , bikes.example.org,localhost,10.0.0.1,shop.example.com,, bad host ')).toEqual(['shop.example.com', 'bikes.example.org']);
    expect(storeHosts(undefined)).toEqual([]);
  });

  it('searches every store, applies price bounds itself and reports a store that failed', async () => {
    fetchMock.mockImplementation(async (url: URL) =>
      url.hostname === 'a.example.com' ? reply([product('one', '97.95'), product('two', '500.00'), { handle: '../x', title: 'bad' }]) : json({}, 500)
    );

    const result = await new ShopifyMarketplace(['a.example.com', 'b.example.com']).search({ query: 'bag', maxPrice: 100 });

    expect(result.success).toBe(true);
    expect(result.note).toContain('b.example.com: Error: returned 500');
    expect(result.listings).toHaveLength(1);
    expect(result.listings[0]).toMatchObject({ id: 'a.example.com/one', price: '97.95', priceNumeric: 97.95, url: 'https://a.example.com/products/one', images: ['https://cdn.shopify.com/a.jpg'], seller: 'a.example.com (Topeak)' });
    const asked = fetchMock.mock.calls[0][0] as URL;
    expect(asked.pathname).toBe('/search/suggest.json');
    expect(asked.searchParams.get('resources[options][unavailable_products]')).toBe('hide');
  });

  it('fails when every store fails or none is configured', async () => {
    fetchMock.mockResolvedValue(json({}, 500));
    expect((await new ShopifyMarketplace(['a.example.com']).search({ query: 'bag' })).success).toBe(false);
    expect((await new ShopifyMarketplace([]).search({ query: 'bag' })).error).toContain('SHOPIFY_STORES');
  });

  it('fetches details only from a configured store', async () => {
    fetchMock.mockResolvedValueOnce(json({ handle: 'one', title: 'Bag one', description: '<p>Roomy <b>bag</b></p>', vendor: 'Topeak', available: false, price: 9795, compare_at_price: 12000, images: ['//cdn.shopify.com/a.jpg', 'https://cdn.shopify.com/b.jpg'] }));
    const shop = new ShopifyMarketplace(['a.example.com']);

    const details = await shop.getListingDetails('a.example.com/one');

    expect(String(fetchMock.mock.calls[0][0])).toBe('https://a.example.com/products/one.js');
    expect(details).toMatchObject({ id: 'a.example.com/one', price: '97.95', originalPrice: '120.00', availability: 'sold', description: 'Roomy bag' });
    expect(details.images).toEqual(['https://cdn.shopify.com/a.jpg', 'https://cdn.shopify.com/b.jpg']);
    await expect(shop.getListingDetails('https://evil.example.net/products/one')).rejects.toThrow('SHOPIFY_STORES');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reads a listing reference from an id or a product URL', () => {
    const stores = ['a.example.com'];
    expect(listingRef('a.example.com/one', stores)).toEqual({ host: 'a.example.com', handle: 'one' });
    expect(listingRef('https://a.example.com/products/one?variant=3', stores)).toEqual({ host: 'a.example.com', handle: 'one' });
    expect(listingRef('a.example.com/collections/all/one', stores)).toBeUndefined();
    expect(listingRef('one', stores)).toBeUndefined();
  });
});

describe('Shop', () => {
  const product = (id: string, amount: number, currency = 'USD', available = true) => ({
    id,
    title: 'Schwinn Sprint',
    media: [{ type: 'image', url: 'https://cdn.shopify.com/a.jpg' }],
    options: [{ name: 'Size' }],
    variants: [{ price: { amount, currency }, url: `https://store.example.com/products/x?variant=1&_gsid=z`, availability: { available }, seller: { name: ' Store ' } }],
  });

  it('always asks for secondhand and sends price bounds in minor units', () => {
    expect(catalogQuery({ query: 'bike', minPrice: 50, maxPrice: 199.99, limit: 500 })).toMatchObject({
      query: 'bike',
      filters: { condition: ['secondhand'], price: { min: 5000, max: 19999 } },
      pagination: { limit: 50 },
    });
    expect(catalogQuery({ query: 'bike' }).filters).toEqual({ condition: ['secondhand'] });
  });

  it('maps products, minor units per currency, and surfaces warnings', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        result: {
          isError: false,
          structuredContent: {
            products: [product('gid://shopify/p/1', 11500), product('gid://shopify/p/2', 6400, 'JPY', false), { id: 'gid://shopify/p/3', title: 'No variant' }],
            messages: [{ type: 'info', content: 'ignored' }, { type: 'warning', content: 'Prices may differ.' }],
            pagination: { total_count: 20 },
          },
        },
      }),
    );

    const result = await new ShopMarketplace().search({ query: 'bike', showSold: true });

    expect(result).toMatchObject({ success: true, totalFound: 20, note: 'Prices may differ.' });
    expect(result.listings).toHaveLength(2);
    expect(result.listings[0]).toMatchObject({ id: 'gid://shopify/p/1', price: '$115.00', priceNumeric: 115, currency: 'USD', url: 'https://store.example.com/products/x?variant=1&_gsid=z', seller: 'Store', hasOptions: true, images: ['https://cdn.shopify.com/a.jpg'] });
    expect(result.listings[1]).toMatchObject({ title: 'Schwinn Sprint [Sold]', priceNumeric: 6400, currency: 'JPY' });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).params.name).toBe('search_catalog');
  });

  it('reports a protocol error or a failed tool call', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: -32602, message: 'limit: maximum constraint failed' } }, 400));
    expect((await new ShopMarketplace().search({ query: 'bike' })).error).toContain('maximum constraint failed');
    fetchMock.mockResolvedValueOnce(json({ result: { isError: true, content: [] } }));
    expect((await new ShopMarketplace().search({ query: 'bike' })).success).toBe(false);
  });
});

describe('ThriftBooks', () => {
  const work = (idWork: number, buyNowPrice: number, buyNowCondition: string | null, availableCopies = 3) => ({
    idWork,
    title: 'Dune',
    workUrl: 'dune-by-frank-herbert',
    iSBN: '0441172717',
    media: 'Mass Market Paperback',
    publisher: 'Ace',
    authors: [{ authorName: 'Frank Herbert' }],
    buyNowPrice,
    buyNowCondition,
    availableCopies,
    lowPrice: 5.09,
    allEditionCount: 141,
    editionImageLarge: 'https://i.thriftbooks.com/api/imagehandler/l/A.jpeg',
  });
  const page = (works: unknown[], totalResults = works.length) =>
    html(`<script>\n    window.searchStoreV2 = ${JSON.stringify({ totalResults, works }, null, 2)};\n</script>`);
  const works = [work(1, 7.89, 'Good'), work(2, 9.99, 'New'), work(3, 0, null, 0), work(4, 6.5, 'Very Good')];

  it('reads in-stock works from the embedded search state', async () => {
    fetchMock.mockResolvedValueOnce(page(works, 23877));

    const result = await new ThriftBooksMarketplace().search({ query: 'dune' });

    expect(String(fetchMock.mock.calls[0][0])).toBe('https://www.thriftbooks.com/browse/?b.search=dune');
    expect(result).toMatchObject({ success: true, totalFound: 23877 });
    expect(result.note).toContain('50 most popular');
    expect(result.listings.map((listing) => listing.id)).toEqual(['1', '2', '4']);
    expect(result.listings[0]).toMatchObject({
      price: '$7.89',
      priceNumeric: 7.89,
      condition: 'Good',
      url: 'https://www.thriftbooks.com/w/dune-by-frank-herbert/1/#isbn=0441172717',
      description: 'by Frank Herbert · Ace · Mass Market Paperback · ISBN 0441172717 · other copies from $5.09',
      images: ['https://i.thriftbooks.com/api/imagehandler/l/A.jpeg'],
      hasOptions: true,
    });
  });

  it('applies price bounds, condition and price sorting to the page', async () => {
    fetchMock.mockImplementation(async () => page(works));
    const ids = async (params: object) => (await new ThriftBooksMarketplace().search({ query: 'dune', ...params })).listings.map((listing) => listing.id);

    expect(await ids({ sort: 'price_low_to_high' })).toEqual(['4', '1', '2']);
    expect(await ids({ condition: 'used' })).toEqual(['1', '4']);
    expect(await ids({ condition: 'new' })).toEqual(['2']);
    expect(await ids({ minPrice: 7, maxPrice: 9 })).toEqual(['1']);
  });

  it('fails on a page without search state', async () => {
    fetchMock.mockResolvedValueOnce(html('<html>blocked</html>'));
    expect((await new ThriftBooksMarketplace().search({ query: 'dune' })).error).toContain('unexpected search page');
  });

  it('reads every copy in stock from a work page, cheapest first', async () => {
    const copy = (name: string, idIq: number | null, price: number | null, quantity = 2) => ({ name, idIq, isbn: '0441172717', price, quantity, isExLibrary: idIq === 12 });
    const data = {
      work: { idWork: 1, title: 'Dune', cleanUrl: 'dune_frank-herbert', synopsis: '<p>A desert planet.</p>', imageUrlLarge: 'https://i.thriftbooks.com/api/imagehandler/l/A.jpeg', totalEditions: 141, lowestEditionPrice: 5.09 },
      authors: [{ name: 'Frank Herbert' }],
      formats: [
        { name: 'Paperback', conditions: [copy('Like New', null, null, 0), copy('Good', 11, 7.89)] },
        { name: 'Hardcover', conditions: [copy('Acceptable', 12, 6.5), copy('New', 13, 21)] },
      ],
    };
    fetchMock.mockResolvedValueOnce(html(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { data } } })}</script>`));

    const details = await new ThriftBooksMarketplace().getListingDetails('https://www.thriftbooks.com/w/anything/1/#isbn=0441172717');

    expect(String(fetchMock.mock.calls[0][0])).toBe('https://www.thriftbooks.com/w/x/1/');
    expect(details).toMatchObject({
      id: '1',
      url: 'https://www.thriftbooks.com/w/dune_frank-herbert/1/',
      title: 'Dune',
      price: '$6.50',
      condition: 'Acceptable (ex-library)',
      availability: 'available',
      description: 'by Frank Herbert\n\nA desert planet.\n\n141 editions in all, from $5.09; listed here is the copy ThriftBooks offers first in each format and condition.',
      optionCount: 3,
      optionValues: { Format: ['Hardcover', 'Paperback'], Condition: ['Acceptable (ex-library)', 'Good', 'New'] },
      priceRange: { low: '$6.50', high: '$21.00' },
    });
    expect(details.options!.map((option) => [option.id, option.url])).toEqual([
      ['12', 'https://www.thriftbooks.com/w/dune_frank-herbert/1/?isbn=0441172717&idiq=12'],
      ['11', 'https://www.thriftbooks.com/w/dune_frank-herbert/1/?isbn=0441172717&idiq=11'],
      ['13', 'https://www.thriftbooks.com/w/dune_frank-herbert/1/?isbn=0441172717&idiq=13'],
    ]);
  });

  it('rejects IDs that are not works and pages for another work', async () => {
    const market = new ThriftBooksMarketplace();
    await expect(market.getListingDetails('dune')).rejects.toThrow('IDs are numbers');
    fetchMock.mockResolvedValueOnce(html('<html></html>'));
    await expect(market.getListingDetails('7')).rejects.toThrow('listing 7 not found');
  });
});
