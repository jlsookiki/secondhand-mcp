/**
 * ThriftBooks marketplace implementation
 *
 * ThriftBooks has no public search API, so this reads the search state its browse page
 * embeds as `window.searchStoreV2`. Each result is a work (a book across its editions)
 * with the copy ThriftBooks would sell first: its price, condition and format.
 *
 * The page only ever serves the 50 most popular matches; its own price, condition and
 * sort controls run in the browser. So those are applied here, to that one page.
 * There are no listing details.
 */

import { BaseMarketplace, CLIENT_USER_AGENT } from './base.js';
import { jsonAfter } from './ksl.js';
import { Listing, SearchParams, SearchResult } from '../types.js';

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
      const response = await fetch(searchUrl(params), {
        headers: { Accept: 'text/html', 'User-Agent': CLIENT_USER_AGENT },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`ThriftBooks returned ${response.status}`);
      const store = pageStore(await response.text());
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
}
