/**
 * KSL Classifieds marketplace implementation
 *
 * KSL Classifieds is the local classifieds site for Utah and its neighbors. It has no public
 * API, so this reads the data its pages stream to the browser. No credentials or browser
 * needed. Only the first page of a search (about a dozen listings) is in the page, and
 * `location` is ignored because every listing is already regional; each one names its city.
 */

import { BaseMarketplace, CLIENT_USER_AGENT, politeFetch } from './base.js';
import { Listing, ListingDetails, SearchParams, SearchResult } from '../types.js';

const SITE = 'https://classifieds.ksl.com';
const REQUEST_TIMEOUT_MS = 20_000;
const FLIGHT_CHUNK = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
const LISTING_ID = /^[1-9]\d*$/;
const LISTING_PATH = /^\/listing\/([1-9]\d*)\/?$/;

const SORT_KEYS: Partial<Record<NonNullable<SearchParams['sort']>, string>> = {
  price_low_to_high: '2',
  price_high_to_low: '3',
};

/** The parts of a KSL listing this adapter reads. Every field is optional because the data is undocumented. */
interface Row {
  id?: number;
  title?: string;
  price?: number | null;
  status?: string;
  archived?: boolean;
  description?: string;
  condition?: string | null;
  displayAt?: number;
  location?: { city?: string; state?: string };
  contact?: { contactName?: string };
  primaryImage?: { url?: string } | null;
  photos?: { url?: string }[] | string;
}

/** KSL takes filters as path segments. Filters it has no equivalent for are left out. */
export function searchUrl(params: SearchParams): string {
  // Wanted ads and jobs share the index; only things for sale belong in a marketplace search.
  const segments = ['keyword', params.query, 'marketType', 'Sale'];
  if (params.minPrice !== undefined) segments.push('priceFrom', String(params.minPrice));
  if (params.maxPrice !== undefined) segments.push('priceTo', String(params.maxPrice));
  if (params.condition === 'new') segments.push('newUsed', 'New');
  const sort = params.sort && SORT_KEYS[params.sort];
  if (sort) segments.push('sort', sort);
  return `${SITE}/search/${segments.map(encodeURIComponent).join('/')}`;
}

/** The text a page streams to the browser, with its script-string escaping undone. */
export function streamedText(html: string): string {
  let text = '';
  for (const [, chunk] of html.matchAll(FLIGHT_CHUNK)) {
    try {
      text += JSON.parse(chunk);
    } catch {
      // A chunk that is not a string literal carries no data.
    }
  }
  return text;
}

/** The JSON value that starts right after the first `marker` in `text`. */
export function jsonAfter(text: string, marker: string): unknown {
  const start = text.indexOf(marker);
  if (start === -1) return undefined;
  const from = start + marker.length;
  let depth = 0;
  let inString = false;
  for (let i = from; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (char === '\\') i++;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{' || char === '[') depth++;
    else if (char === '}' || char === ']') {
      if (--depth === 0) {
        try {
          return JSON.parse(text.slice(from, i + 1));
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

export function listingIdFrom(input: string): string | undefined {
  if (LISTING_ID.test(input)) return input;
  const url = URL.canParse(input) ? new URL(input) : undefined;
  return url?.origin === SITE ? url.pathname.match(LISTING_PATH)?.[1] : undefined;
}

function rowId(row: Row): string | undefined {
  const id = String(row?.id ?? '');
  return LISTING_ID.test(id) ? id : undefined;
}

function priceOf(row: Row): number | undefined {
  return typeof row.price === 'number' && Number.isFinite(row.price) && row.price >= 0 ? row.price : undefined;
}

function place(row: Row): string | undefined {
  return [row.location?.city, row.location?.state].filter(Boolean).join(', ') || undefined;
}

/** KSL serves a cropped thumbnail through a `filter` parameter; without it the photo is full size. */
function photo(url: string | undefined): string | undefined {
  return url?.startsWith('https://') ? url.split('?')[0] : undefined;
}

export function rowListing(row: Row): Listing | undefined {
  const id = rowId(row);
  const title = row.title?.trim();
  if (!id || !title) return undefined;
  const price = priceOf(row);
  const image = photo(row.primaryImage?.url);
  return {
    id,
    title,
    price: price === undefined ? 'Price not listed' : `$${price.toFixed(2)}`,
    ...(price !== undefined && { priceNumeric: price, currency: 'USD' }),
    location: place(row),
    url: `${SITE}/listing/${id}`,
    images: image ? [image] : [],
    marketplace: 'ksl',
    scrapedAt: new Date().toISOString(),
  };
}

export function rowDetails(row: Row, id: string): ListingDetails {
  const price = priceOf(row);
  const photos = Array.isArray(row.photos) ? row.photos.map((entry) => photo(entry?.url)) : [photo(row.primaryImage?.url)];
  return {
    id,
    url: `${SITE}/listing/${id}`,
    title: row.title?.trim(),
    ...(price !== undefined && { price: `$${price.toFixed(2)}`, priceNumeric: price }),
    // "UsedGood" reads better as "Used Good".
    condition: row.condition ? row.condition.replace(/([a-z])([A-Z])/g, '$1 $2') : undefined,
    ...(typeof row.displayAt === 'number' && { listedAt: new Date(row.displayAt * 1000).toISOString() }),
    availability: row.archived || (row.status && row.status !== 'Active') ? 'unavailable' : 'available',
    images: photos.filter((url): url is string => url !== undefined),
    location: place(row),
    seller: row.contact?.contactName,
    description: row.description?.trim() || undefined,
  };
}

export class KslMarketplace extends BaseMarketplace {
  readonly name = 'ksl';
  readonly displayName = 'KSL Classifieds';
  readonly requiresAuth = false;

  async search(params: SearchParams): Promise<SearchResult> {
    try {
      const text = streamedText(await this.page(searchUrl(params)));
      const results = jsonAfter(text, '"results":');
      // Results arrive as a list of pages, and a search with no matches as an empty list.
      if (!Array.isArray(results)) throw new Error('KSL returned an unexpected search page');

      const rows = (results as unknown[]).flat() as Row[];
      const listings = rows.map(rowListing).filter((listing): listing is Listing => listing !== undefined);
      const total = (jsonAfter(text, '"pageInfo":') as { total?: number }[] | undefined)?.[0]?.total;
      return {
        marketplace: this.name,
        success: true,
        listings: listings.slice(0, params.limit ?? 20),
        ...(typeof total === 'number' && { totalFound: total }),
      };
    } catch (failure) {
      return this.createError(`KSL search failed: ${failure}`);
    }
  }

  async getListingDetails(input: string): Promise<ListingDetails> {
    const id = listingIdFrom(input);
    if (!id) throw new Error('KSL listing IDs are numbers; a classifieds.ksl.com/listing/ URL also works');

    const text = streamedText(await this.page(`${SITE}/listing/${id}`));
    // The page mentions other listings too, so start from the one that carries this id.
    const at = text.indexOf(`"listing":{"id":${id},`);
    const row = at === -1 ? undefined : (jsonAfter(text.slice(at), '"listing":') as Row | undefined);
    if (!row || rowId(row) !== id) throw new Error(`KSL listing ${id} not found`);
    return rowDetails(row, id);
  }

  private async page(url: string): Promise<string> {
    const response = await politeFetch(url, { headers: { Accept: 'text/html', 'User-Agent': CLIENT_USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`KSL returned ${response.status}`);
    return response.text();
  }
}
