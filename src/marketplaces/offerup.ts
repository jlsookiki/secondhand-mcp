/**
 * OfferUp marketplace implementation
 *
 * OfferUp has no public API, so this reads the JSON its search page embeds. No credentials
 * or browser needed. OfferUp is local and picks the area from the network location of
 * whoever asks, so results are for wherever this server runs; `location` cannot change it.
 * Only the first page (up to 50 listings) is available, and listing pages refuse plain
 * requests, so there are no listing details.
 */

import { BaseMarketplace, CLIENT_USER_AGENT, politeFetch } from './base.js';
import { Listing, SearchParams, SearchResult } from '../types.js';

const SITE = 'https://offerup.com';
const REQUEST_TIMEOUT_MS = 20_000;
const NEXT_DATA = /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s;

const SORT_KEYS: Partial<Record<NonNullable<SearchParams['sort']>, string>> = {
  newest: '-posted',
  price_low_to_high: 'price',
  price_high_to_low: '-price',
};

/** The parts of a search tile this adapter reads. Every field is optional because the data is undocumented. */
interface Tile {
  tileType?: string;
  listing?: {
    listingId?: string;
    title?: string;
    price?: string | number | null;
    locationName?: string | null;
    conditionText?: string | null;
    image?: { url?: string } | null;
  };
}

/** Filters OfferUp has no equivalent for are left out, the same way the other marketplaces ignore them. */
export function searchUrl(params: SearchParams): URL {
  const url = new URL('/search', SITE);
  url.searchParams.set('q', params.query);
  if (params.minPrice !== undefined) url.searchParams.set('price_min', String(params.minPrice));
  if (params.maxPrice !== undefined) url.searchParams.set('price_max', String(params.maxPrice));
  if (params.radius !== undefined) url.searchParams.set('distance', String(Math.round(params.radius)));
  if (params.condition === 'new') url.searchParams.set('condition', 'NEW');
  const sort = params.sort && SORT_KEYS[params.sort];
  if (sort) url.searchParams.set('sort', sort);
  return url;
}

export function tilesFrom(html: string): Tile[] | undefined {
  const json = html.match(NEXT_DATA)?.[1];
  if (!json) return undefined;
  try {
    const tiles = JSON.parse(json)?.props?.pageProps?.searchFeedResponse?.looseTiles;
    return Array.isArray(tiles) ? tiles : undefined;
  } catch {
    return undefined;
  }
}

export function tileListing(tile: Tile): Listing | undefined {
  const listing = tile?.tileType === 'LISTING' ? tile.listing : undefined;
  const id = listing?.listingId;
  const title = listing?.title?.trim();
  if (!listing || !id || !/^[\w-]+$/.test(id) || !title) return undefined;

  const price = listing.price === null || listing.price === undefined || listing.price === '' ? NaN : Number(listing.price);
  const priced = Number.isFinite(price) && price >= 0;
  const image = listing.image?.url;
  return {
    id,
    title,
    price: priced ? (price === 0 ? 'Free' : `$${price.toFixed(2)}`) : 'Price not listed',
    ...(priced && { priceNumeric: price, currency: 'USD' }),
    location: listing.locationName ?? undefined,
    url: `${SITE}/item/detail/${id}`,
    images: image?.startsWith('https://') ? [image] : [],
    condition: listing.conditionText ?? undefined,
    marketplace: 'offerup',
    scrapedAt: new Date().toISOString(),
  };
}

export class OfferUpMarketplace extends BaseMarketplace {
  readonly name = 'offerup';
  readonly displayName = 'OfferUp';
  readonly requiresAuth = false;

  async search(params: SearchParams): Promise<SearchResult> {
    try {
      const response = await politeFetch(searchUrl(params), {
        headers: { Accept: 'text/html', 'User-Agent': CLIENT_USER_AGENT },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`OfferUp returned ${response.status}`);
      const tiles = tilesFrom(await response.text());
      if (!tiles) throw new Error('OfferUp returned an unexpected search page');

      const listings = tiles.map(tileListing).filter((listing): listing is Listing => listing !== undefined);
      return {
        marketplace: this.name,
        success: true,
        listings: listings.slice(0, params.limit ?? 20),
        ...(params.location && { note: 'OfferUp shows listings near where this server runs; it ignored the location.' }),
      };
    } catch (failure) {
      return this.createError(`OfferUp search failed: ${failure}`);
    }
  }
}
