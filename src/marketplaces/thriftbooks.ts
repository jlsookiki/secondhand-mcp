/**
 * ThriftBooks marketplace implementation
 *
 * ThriftBooks has no public search API, so this reads the search state its browse page
 * embeds as `window.searchStoreV2`. Each result is a work (a book across its editions)
 * with the copy ThriftBooks would sell first: its price, condition and format.
 *
 * The page only ever serves the 50 most popular matches; its own price, condition and
 * sort controls run in the browser. So those are applied here, to that one page.
 *
 * Listing details come from the work's own page, whose Next.js state lists every
 * format and condition in stock, each with the copy ThriftBooks offers first.
 */

import { convert } from 'html-to-text';
import { BaseMarketplace, CLIENT_USER_AGENT, politeFetch } from './base.js';
import { jsonAfter } from './ksl.js';
import { Listing, ListingDetails, ListingOption, SearchParams, SearchResult } from '../types.js';

const SITE = 'https://www.thriftbooks.com';
const REQUEST_TIMEOUT_MS = 20_000;

/** The parts of a search result this adapter reads. Every field is optional because the page is not a documented API. */
interface Work {
  idWork?: number;
  title?: string;
  workUrl?: string;
  iSBN?: string;
  media?: string;
  publisher?: string;
  authors?: { authorName?: string }[];
  buyNowPrice?: number;
  buyNowCondition?: string | null;
  buyNowIsExLib?: boolean;
  availableCopies?: number;
  lowPrice?: number;
  allEditionCount?: number;
  editionImageLarge?: string;
  imageUrl?: string;
}

interface SearchStore {
  totalResults?: number;
  works?: Work[];
}

export function searchUrl(params: SearchParams): URL {
  const url = new URL('/browse/', SITE);
  url.searchParams.set('b.search', params.query);
  return url;
}

/** The page's results in order, or undefined when the page carries no search state at all. */
export function pageStore(html: string): SearchStore | undefined {
  const store = jsonAfter(html, 'window.searchStoreV2 =') as SearchStore | undefined;
  return Array.isArray(store?.works) ? store : undefined;
}

export function workListing(work: Work): Listing | undefined {
  const title = work?.title?.trim();
  const price = work?.buyNowPrice;
  // Out-of-stock works come back with no copies and a price of 0.
  if (!Number.isInteger(work?.idWork) || !title || !work.workUrl || !work.availableCopies || typeof price !== 'number' || price <= 0) return undefined;

  const authors = (work.authors ?? []).map((author) => author.authorName).filter(Boolean);
  const cheaper = typeof work.lowPrice === 'number' && work.lowPrice > 0 && work.lowPrice < price;
  const facts = [
    authors.length > 0 && `by ${authors.join(', ')}`,
    work.publisher,
    work.media,
    work.iSBN && `ISBN ${work.iSBN}`,
    work.buyNowIsExLib && 'ex-library copy',
    cheaper && `other copies from $${work.lowPrice!.toFixed(2)}`,
  ].filter(Boolean);
  const image = work.editionImageLarge ?? work.imageUrl;

  return {
    id: String(work.idWork),
    title,
    price: `$${price.toFixed(2)}`,
    priceNumeric: price,
    currency: 'USD',
    ...(facts.length > 0 && { description: facts.join(' · ') }),
    url: `${SITE}/w/${encodeURIComponent(work.workUrl)}/${work.idWork}/${work.iSBN ? `#isbn=${encodeURIComponent(work.iSBN)}` : ''}`,
    images: image?.startsWith('https://') ? [image] : [],
    seller: 'ThriftBooks',
    ...(work.buyNowCondition && { condition: work.buyNowCondition }),
    marketplace: 'thriftbooks',
    scrapedAt: new Date().toISOString(),
    ...((work.allEditionCount ?? 0) > 1 && { hasOptions: true }),
  };
}

/** The parts of a work page this adapter reads. */
interface Copy {
  name?: string;
  idIq?: number | null;
  isbn?: string;
  price?: number | null;
  quantity?: number;
  isExLibrary?: boolean | null;
  hasNoDustJacket?: boolean | null;
}

interface WorkPage {
  work?: { idWork?: number; title?: string; cleanUrl?: string; synopsis?: string; imageUrlLarge?: string; totalEditions?: number; lowestEditionPrice?: number };
  authors?: { name?: string }[];
  formats?: { name?: string; conditions?: Copy[] }[];
}

/** A work's ID from the ID itself or from a thriftbooks.com/w/ URL. */
export function workIdFrom(input: string): string | undefined {
  return input.trim().match(/^(\d+)$|thriftbooks\.com\/w\/[^/]+\/(\d+)/)?.slice(1).find(Boolean);
}

/** The page's work, or undefined when the page carries none. */
export function pageWork(html: string): WorkPage | undefined {
  const state = jsonAfter(html, '<script id="__NEXT_DATA__" type="application/json">') as { props?: { pageProps?: { data?: WorkPage } } } | undefined;
  return state?.props?.pageProps?.data;
}

export function workDetails(page: WorkPage, id: string): ListingDetails {
  const work = page.work ?? {};
  const url = `${SITE}/w/${encodeURIComponent(work.cleanUrl ?? 'x')}/${id}/`;
  const usd = (price: number) => `$${price.toFixed(2)}`;

  // Conditions with nothing in stock are still listed, with no price and no copies.
  const options: ListingOption[] = (page.formats ?? [])
    .flatMap((format) =>
      (format.conditions ?? []).flatMap((copy): ListingOption[] => {
        if (!copy.idIq || !copy.name || !copy.quantity || typeof copy.price !== 'number' || copy.price <= 0) return [];
        const flaws = [copy.isExLibrary && 'ex-library', copy.hasNoDustJacket && 'no dust jacket'].filter(Boolean);
        return [
          {
            id: String(copy.idIq),
            aspects: { ...(format.name && { Format: format.name }), Condition: flaws.length > 0 ? `${copy.name} (${flaws.join(', ')})` : copy.name },
            price: usd(copy.price),
            priceNumeric: copy.price,
            available: true,
            url: `${url}?${new URLSearchParams({ ...(copy.isbn && { isbn: copy.isbn }), idiq: String(copy.idIq) })}`,
          },
        ];
      })
    )
    .sort((a, b) => a.priceNumeric! - b.priceNumeric!);
  const cheapest = options[0];
  const dearest = options[options.length - 1];
  const axes = ['Format', 'Condition'].filter((axis) => options.some((option) => option.aspects[axis]));

  const authors = (page.authors ?? []).map((author) => author.name).filter(Boolean);
  const editions = work.totalEditions ?? 0;
  const description = [
    authors.length > 0 && `by ${authors.join(', ')}`,
    work.synopsis && convert(work.synopsis, { wordwrap: false }).trim(),
    // ponytail: one copy per format and condition, as the page shows; follow the all-editions page if someone needs every edition.
    editions > 1 && `${editions} editions in all${work.lowestEditionPrice ? `, from ${usd(work.lowestEditionPrice)}` : ''}; listed here is the copy ThriftBooks offers first in each format and condition.`,
  ].filter(Boolean);

  return {
    id,
    url,
    title: work.title?.trim(),
    ...(cheapest && { price: cheapest.price, priceNumeric: cheapest.priceNumeric, condition: cheapest.aspects.Condition }),
    availability: cheapest ? 'available' : 'unavailable',
    images: work.imageUrlLarge?.startsWith('https://') ? [work.imageUrlLarge] : [],
    seller: 'ThriftBooks',
    ...(description.length > 0 && { description: description.join('\n\n') }),
    ...(options.length > 1 && {
      optionAxes: axes,
      optionValues: Object.fromEntries(axes.map((axis) => [axis, [...new Set(options.map((option) => option.aspects[axis]).filter(Boolean))]])),
      ...(dearest.priceNumeric! > cheapest.priceNumeric! && {
        priceRange: { low: cheapest.price!, high: dearest.price!, lowNumeric: cheapest.priceNumeric, highNumeric: dearest.priceNumeric },
      }),
      options,
      optionCount: options.length,
    }),
  };
}

function wanted(listing: Listing, params: SearchParams): boolean {
  const price = listing.priceNumeric ?? 0;
  if (price < (params.minPrice ?? 0) || price > (params.maxPrice ?? Infinity)) return false;
  const isNew = listing.condition === 'New';
  if (params.condition === 'new') return isNew;
  return !params.condition || params.condition === 'any' || !isNew;
}

export class ThriftBooksMarketplace extends BaseMarketplace {
  readonly name = 'thriftbooks';
  readonly displayName = 'ThriftBooks';
  readonly requiresAuth = false;

  async search(params: SearchParams): Promise<SearchResult> {
    try {
      const store = pageStore(await this.page(searchUrl(params)));
      if (!store) throw new Error('ThriftBooks returned an unexpected search page');

      const listings = store.works!
        .map(workListing)
        .filter((listing): listing is Listing => listing !== undefined)
        .filter((listing) => wanted(listing, params));
      const direction = params.sort === 'price_low_to_high' ? 1 : params.sort === 'price_high_to_low' ? -1 : 0;
      if (direction) listings.sort((a, b) => direction * (a.priceNumeric! - b.priceNumeric!));

      return {
        marketplace: this.name,
        success: true,
        listings: listings.slice(0, params.limit ?? 20),
        ...(typeof store.totalResults === 'number' && { totalFound: store.totalResults }),
        ...((store.totalResults ?? 0) > store.works!.length && {
          note: 'ThriftBooks only offers its 50 most popular matches here; filters and sorting apply within those, so a narrower query finds more.',
        }),
      };
    } catch (failure) {
      return this.createError(`ThriftBooks search failed: ${failure instanceof Error ? failure.message : failure}`);
    }
  }

  async getListingDetails(input: string): Promise<ListingDetails> {
    const id = workIdFrom(input);
    if (!id) throw new Error('ThriftBooks listing IDs are numbers; a thriftbooks.com/w/ URL also works');

    // The ID alone decides the page; ThriftBooks redirects to the right title in the URL.
    const page = pageWork(await this.page(new URL(`/w/x/${id}/`, SITE)));
    if (String(page?.work?.idWork) !== id) throw new Error(`ThriftBooks listing ${id} not found`);
    return workDetails(page!, id);
  }

  private async page(url: URL): Promise<string> {
    const response = await politeFetch(url, { headers: { Accept: 'text/html', 'User-Agent': CLIENT_USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`ThriftBooks returned ${response.status}`);
    return response.text();
  }
}
