import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JawaMarketplace } from '../src/marketplaces/jawa/index.js';
import { listingIdFrom } from '../src/marketplaces/jawa/parse.js';
import { searchQuery } from '../src/marketplaces/jawa/query.js';

function fixture(name: 'search' | 'details') {
  return JSON.parse(readFileSync(new URL(`./fixtures/jawa-${name}.json`, import.meta.url), 'utf8'));
}

/** A Jawa page: the data rides in a dehydrated query inside __NEXT_DATA__. */
function page(key: string, data: unknown): Response {
  const next = { props: { pageProps: { dehydratedState: { queries: [{ queryKey: [key], state: { data } }] } } } };
  return new Response(`<html><script id="__NEXT_DATA__" type="application/json" nonce="">${JSON.stringify(next)}</script></html>`);
}

let fetchMock: ReturnType<typeof vi.fn>;
let jawa: JawaMarketplace;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('REQUEST_GAP_MS', '0');
  jawa = new JawaMarketplace();
});

describe('search', () => {
  it('turns embedded products into listings with dollar prices and shipping', async () => {
    fetchMock.mockResolvedValueOnce(page('search', fixture('search')));

    const result = await jawa.search({ query: '3080' });

    expect(result).toMatchObject({ marketplace: 'jawa', success: true, totalFound: 43 });
    const [free, flat, calculated] = result.listings;
    expect(free).toMatchObject({
      id: '154841',
      price: '$1579.00',
      priceNumeric: 1579,
      currency: 'USD',
      condition: 'Used, Good',
      seller: 'Ctrl+Alt+Elite PC',
      shipping: 'Free',
      total: '$1579.00',
      marketplace: 'jawa',
    });
    expect(free.url).toMatch(/^https:\/\/www\.jawa\.gg\/product\/154841\//);
    expect(free.images).toEqual(['https://www.jawa.gg/images/production-listing-8c9e4ce6b2569d923476a4fa50ff2aaf/public']);
    expect(flat.shipping).toBe('$50.00');
    expect(flat.total).toBe(`$${(flat.priceNumeric! + 50).toFixed(2)}`);
    // Jawa-fulfilled listings carry no rate, so no shipping or total is claimed.
    expect(calculated.shipping).toBeUndefined();
    expect(calculated.total).toBeUndefined();
  });

  it('stops after a short page and honors limit', async () => {
    fetchMock.mockResolvedValueOnce(page('search', fixture('search')));

    const result = await jawa.search({ query: '3080', limit: 2 });

    expect(result.listings).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('marks sold listings', async () => {
    const data = fixture('search');
    data.products[0].is_sold_out = true;
    fetchMock.mockResolvedValueOnce(page('search', data));

    const result = await jawa.search({ query: '3080', showSold: true });

    expect(result.listings[0].title.endsWith(' [Sold]')).toBe(true);
  });

  it.each([
    ['an error status', () => new Response('nope', { status: 503 }), '503'],
    ['a page without embedded data', () => new Response('<html></html>'), 'unexpected search page'],
    ['a page whose embedded data is not JSON', () => new Response('<script id="__NEXT_DATA__">{oops</script>'), 'unexpected search page'],
  ])('reports %s as a failure instead of throwing', async (_name, response, message) => {
    fetchMock.mockResolvedValueOnce(response());

    const result = await jawa.search({ query: '3080' });

    expect(result.success).toBe(false);
    expect(result.error).toContain(message);
  });
});

describe('searchQuery', () => {
  it('sends prices in cents, repeats conditions and sorts the parameters', () => {
    const query = searchQuery(
      { query: 'rtx 3080', minPrice: 300, maxPrice: 499.99, condition: 'used', sort: 'price_low_to_high', category: '6', showSold: true },
      2
    );

    expect(query.toString()).toBe(
      'categoryIds=6&conditions=used&conditions=used-good&maxPrice=49999&minPrice=30000&name=rtx+3080&page=2&showSold=yes&sortBy=priceAsc'
    );
  });

  it('leaves out filters Jawa has no equivalent for', () => {
    expect(searchQuery({ query: 'gpu', condition: 'any', category: 'GPUs' }, 1).toString()).toBe('name=gpu&page=1');
  });
});

describe('getListingDetails', () => {
  it('reads a product page by id or link', async () => {
    fetchMock.mockImplementation(async () => page('listings-product', fixture('details')));

    const details = await jawa.getListingDetails('https://www.jawa.gg/product/154841/anything');

    expect(String(fetchMock.mock.calls[0][0])).toBe('https://www.jawa.gg/product/154841');
    expect(details).toMatchObject({
      id: '154841',
      price: '$1579.00',
      condition: 'Used, Good',
      availability: 'available',
      shipping: 'Free',
      seller: 'Ctrl+Alt+Elite PC',
    });
    expect(details.originalPrice).toBeUndefined();
    expect(details.images).toHaveLength(4);
    expect(details.description).toContain('CPU Model: Ryzen 7 5800X');
  });

  it('reports a reduced price and a sold listing', async () => {
    fetchMock.mockResolvedValueOnce(page('listings-product', { ...fixture('details'), original_price: 170000, is_sold_out: true }));

    const details = await jawa.getListingDetails('154841');

    expect(details.originalPrice).toBe('$1700.00');
    expect(details.availability).toBe('sold');
  });

  it('rejects an id it cannot read and a page for another listing', async () => {
    await expect(jawa.getListingDetails('https://example.com/product/1')).rejects.toThrow('listing IDs are numbers');
    fetchMock.mockResolvedValueOnce(page('listings-product', fixture('details')));
    await expect(jawa.getListingDetails('999')).rejects.toThrow('not found');
  });
});

describe('listingIdFrom', () => {
  it.each([
    ['154841', '154841'],
    ['https://www.jawa.gg/product/154841/some-slug', '154841'],
    ['https://jawa.gg/product/154841', '154841'],
    ['https://www.jawa.gg/shop/search?name=154841', undefined],
    ['abc', undefined],
  ])('%s -> %s', (input, id) => {
    expect(listingIdFrom(input)).toBe(id);
  });
});
