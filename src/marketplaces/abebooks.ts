/**
 * AbeBooks marketplace implementation
 *
 * AbeBooks has no public search API, so this reads the schema.org list its search page
 * embeds, plus the condition grade and shipping price shown beside each result. No
 * credentials or browser needed. There are no listing details; a search result already
 * carries the author, publisher, format and ISBN.
 */

import { BaseMarketplace, CLIENT_USER_AGENT, noteReply, parsePrice, politeFetch } from './base.js';
import { Listing, SearchParams, SearchResult } from '../types.js';

const SITE = 'https://www.abebooks.com';
const PAGE_SIZE = 30;
const MAX_PAGES = 3;
const REQUEST_TIMEOUT_MS = 20_000;
const LD_JSON = /<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs;

const SORT_KEYS: Partial<Record<NonNullable<SearchParams['sort']>, string>> = {
  price_low_to_high: '2',
  price_high_to_low: '1',
};

// AbeBooks' own filter ids for new and used books.
const CONDITION_IDS: Partial<Record<NonNullable<SearchParams['condition']>, string>> = {
  new: '100121501',
  used: '100121503',
};

/** The parts of a schema.org Book this adapter reads. Every field is optional because the markup is not a documented API. */
interface Book {
  name?: string;
  isbn?: string;
  bookFormat?: string;
  author?: { name?: string };
  publisher?: { name?: string };
  image?: string;
  url?: string;
  offers?: {
    price?: number | string;
    priceCurrency?: string;
    itemCondition?: string;
    sku?: string;
    seller?: { name?: string };
  };
}

/** Filters AbeBooks has no equivalent for are left out, the same way the other marketplaces ignore them. */
export function searchUrl(params: SearchParams, offset: number): URL {
  const url = new URL('/servlet/SearchResults', SITE);
  url.searchParams.set('kn', params.query);
  url.searchParams.set('ds', String(PAGE_SIZE));
  if (offset > 0) url.searchParams.set('bsi', String(offset));
  if (params.minPrice !== undefined) url.searchParams.set('prl', String(params.minPrice));
  if (params.maxPrice !== undefined) url.searchParams.set('prh', String(params.maxPrice));
  const sort = params.sort && SORT_KEYS[params.sort];
  if (sort) url.searchParams.set('sortby', sort);
  const condition = params.condition && CONDITION_IDS[params.condition];
  if (condition) url.searchParams.set('n', condition);
  return url;
}

/** The page's results in order, or undefined when the page carries no result list at all. */
export function pageListings(html: string): Listing[] | undefined {
  for (const [, json] of html.matchAll(LD_JSON)) {
    let doc: { '@type'?: string; itemListElement?: { item?: Book }[] };
    try {
      doc = JSON.parse(json);
    } catch {
      continue;
    }
    if (doc?.['@type'] !== 'ItemList' || !Array.isArray(doc.itemListElement)) continue;
    return doc.itemListElement
      .map((element, index) => (element?.item ? bookListing(element.item, html, index) : undefined))
      .filter((listing): listing is Listing => listing !== undefined);
  }
  return undefined;
}

function bookListing(book: Book, html: string, index: number): Listing | undefined {
  const id = String(book.offers?.sku ?? '');
  const title = book.name?.trim();
  const url = book.url;
  if (!/^\d+$/.test(id) || !title || !url?.startsWith(`${SITE}/`)) return undefined;

  const price = Number(book.offers?.price);
  const priced = book.offers?.price !== undefined && Number.isFinite(price) && price >= 0;
  const currency = book.offers?.priceCurrency ?? 'USD';
  const money = (amount: number) => (currency === 'USD' ? `$${amount.toFixed(2)}` : `${currency} ${amount.toFixed(2)}`);
  const shipping = shippingCost(html, index);
  const facts = [
    book.author?.name && `by ${book.author.name}`,
    book.publisher?.name,
    book.bookFormat?.split('/').pop(),
    book.isbn && `ISBN ${book.isbn}`,
  ].filter(Boolean);

  return {
    id,
    title,
    price: priced ? money(price) : 'Price not listed',
    ...(priced && { priceNumeric: price, currency }),
    ...(facts.length > 0 && { description: facts.join(' · ') }),
    url,
    images: book.image?.startsWith('https://') ? [book.image] : [],
    seller: book.offers?.seller?.name,
    condition: shownCondition(html, index) ?? book.offers?.itemCondition?.split('/').pop()?.replace(/Condition$/, ''),
    ...(shipping !== undefined && { shipping: shipping === 0 ? 'Free' : money(shipping) }),
    ...(priced && shipping !== undefined && { total: money(price + shipping) }),
    marketplace: 'abebooks',
    scrapedAt: new Date().toISOString(),
  };
}

/** The grade shown beside result `index`, e.g. "Used - Very good"; the embedded list only says new or used. */
function shownCondition(html: string, index: number): string | undefined {
  const start = html.indexOf(`data-test-id="listing-book-condition-${index}"`);
  if (start === -1) return undefined;
  return html.slice(start, start + 600).match(/data-test-id="listing-condition">([^<]+)</)?.[1].trim();
}

/** What result `index` costs to ship to the US, when the page states it. */
function shippingCost(html: string, index: number): number | undefined {
  const start = html.indexOf(`data-test-id="item-shipping-price-${index}"`);
  if (start === -1) return undefined;
  const text = html.slice(start, start + 400).match(/<span[^>]*>([^<]*shipping[^<]*)</i)?.[1];
  if (!text) return undefined;
  if (/free/i.test(text)) return 0;
  return parsePrice(text.replace(/^[A-Z]{2}(?=\$)/, ''))?.numeric;
}

export class AbeBooksMarketplace extends BaseMarketplace {
  readonly name = 'abebooks';
  readonly displayName = 'AbeBooks';
  readonly requiresAuth = false;

  async search(params: SearchParams): Promise<SearchResult> {
    const limit = Math.min(params.limit ?? 20, PAGE_SIZE * MAX_PAGES);
    const start = params.offset ?? 0;
    const listings: Listing[] = [];
    const seen = new Set<string>();

    try {
      for (let page = 0; page < MAX_PAGES && listings.length < limit; page++) {
        const url = searchUrl(params, start + page * PAGE_SIZE);
        const response = await politeFetch(url, {
          headers: { Accept: 'text/html', 'User-Agent': CLIENT_USER_AGENT },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        // AbeBooks answers 202 with a browser check when one client asks too often.
        if (response.status === 202) {
          noteReply(url, true);
          throw new Error('AbeBooks is limiting requests from this client; try again later');
        }
        if (!response.ok) throw new Error(`AbeBooks returned ${response.status}`);
        const html = await response.text();
        const rows = pageListings(html);
        // A search with no matches is a page with no list, so only a page without the search form is a failure.
        if (!rows && !html.includes('SearchResults')) throw new Error('AbeBooks returned an unexpected search page');

        for (const row of rows ?? []) {
          // Sellers pricing in another currency can land a few cents outside the bounds AbeBooks applied.
          const price = row.priceNumeric ?? 0;
          if (price < (params.minPrice ?? 0) || price > (params.maxPrice ?? Infinity)) continue;
          if (seen.has(row.id) || listings.length >= limit) continue;
          seen.add(row.id);
          listings.push(row);
        }
        if ((rows?.length ?? 0) < PAGE_SIZE) break;
      }
    } catch (failure) {
      if (listings.length === 0) return this.createError(`AbeBooks search failed: ${failure}`);
      return { marketplace: this.name, success: true, listings, note: `Later pages failed: ${failure}` };
    }

    return { marketplace: this.name, success: true, listings };
  }
}
