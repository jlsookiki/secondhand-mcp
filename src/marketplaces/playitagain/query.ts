import { Listing, SearchParams } from '../../types.js';
import { SITE } from './parse.js';

const SORT_KEYS: Partial<Record<NonNullable<SearchParams['sort']>, string>> = {
  relevance: 'relevance',
  newest: 'newest',
  price_low_to_high: 'priceasc',
  price_high_to_low: 'pricedesc',
};

/** Products are listed only as new or used, so every finer condition counts as used. */
const LISTED_CONDITIONS: Partial<Record<NonNullable<SearchParams['condition']>, 'new' | 'used'>> = {
  new: 'new',
  like_new: 'used',
  excellent: 'used',
  good: 'used',
  fair: 'used',
  used: 'used',
};

/** Filters the storefront has no equivalent for are left out, the same way the other marketplaces ignore them. */
export function searchUrl(params: SearchParams, page: number): URL {
  const url = new URL('/search.php', SITE);
  url.searchParams.set('search_query', params.query);
  url.searchParams.set('section', 'product');
  url.searchParams.set('page', String(page));
  url.searchParams.set('sort', (params.sort && SORT_KEYS[params.sort]) ?? SORT_KEYS.relevance!);
  return url;
}

/** Price and condition aren't search parameters on the storefront, so they are checked on each listing instead. */
export function matchesFilters(listing: Listing, params: SearchParams): boolean {
  const condition = listedCondition(params);
  if (condition && listing.condition?.toLowerCase() !== condition) return false;
  if (params.minPrice === undefined && params.maxPrice === undefined) return true;
  // Bounds carry no currency, so Canadian listings are never compared against them.
  if (listing.currency !== 'USD' || listing.priceNumeric === undefined) return false;
  return listing.priceNumeric >= (params.minPrice ?? 0) && listing.priceNumeric <= (params.maxPrice ?? Infinity);
}

export function hasListingFilters(params: SearchParams): boolean {
  return listedCondition(params) !== undefined || params.minPrice !== undefined || params.maxPrice !== undefined;
}

function listedCondition({ condition }: SearchParams): 'new' | 'used' | undefined {
  return condition && LISTED_CONDITIONS[condition];
}
