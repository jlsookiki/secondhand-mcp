import { SearchParams } from '../../types.js';

/** Jawa serves 20 results a page and ignores requests for more. */
export const PAGE_SIZE = 20;

const SORT_KEYS: Partial<Record<NonNullable<SearchParams['sort']>, string>> = {
  relevance: 'relevance',
  newest: 'date',
  most_popular: 'mostWatched',
  price_low_to_high: 'priceAsc',
  price_high_to_low: 'priceDesc',
};

// Jawa's grades: bnib (new in box), bnob (new open box), used (like new), used-good, as-is (for parts).
const CONDITION_KEYS: Partial<Record<NonNullable<SearchParams['condition']>, string[]>> = {
  new: ['bnib', 'bnob'],
  like_new: ['used'],
  excellent: ['used'],
  good: ['used-good'],
  fair: ['as-is'],
  used: ['used', 'used-good'],
};

const CATEGORY_ID = /^[1-9]\d*$/;
const CENTS = 100;

/** Filters Jawa has no equivalent for are left out, the same way the other marketplaces ignore them. */
export function searchQuery(params: SearchParams, page: number): URLSearchParams {
  const query = new URLSearchParams({ name: params.query, page: String(page) });
  const sort = params.sort && SORT_KEYS[params.sort];
  if (sort) query.set('sortBy', sort);
  if (params.minPrice !== undefined) query.set('minPrice', String(Math.round(params.minPrice * CENTS)));
  if (params.maxPrice !== undefined) query.set('maxPrice', String(Math.round(params.maxPrice * CENTS)));
  for (const key of (params.condition && CONDITION_KEYS[params.condition]) ?? []) query.append('conditions', key);
  if (params.category && CATEGORY_ID.test(params.category)) query.set('categoryIds', params.category);
  if (params.showSold) query.set('showSold', 'yes');
  // Jawa redirects to the alphabetical order; asking for it directly saves the round trip.
  query.sort();
  return query;
}
