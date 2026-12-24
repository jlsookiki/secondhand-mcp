import { describe, expect, it } from 'vitest';
import { inOrder, reordersListings } from '../src/marketplaces/listing-order.js';
import type { Listing, Sort } from '../src/types.js';

const listing = (id: string, price: string, priceNumeric?: number, listedAt?: string): Listing => ({
  id,
  title: id,
  price,
  priceNumeric,
  listedAt,
  url: `https://example.com/${id}`,
  marketplace: 'facebook',
  scrapedAt: '2026-12-24T00:00:00.000Z',
});

const SHELF = [
  listing('mid', '$50', 50, '2026-12-02T00:00:00.000Z'),
  listing('unpriced', 'Price not listed'),
  listing('high', '$90', 90, '2026-12-03T00:00:00.000Z'),
  listing('free', 'Free', undefined, '2026-12-01T00:00:00.000Z'),
];

describe('inOrder', () => {
  it.each([
    ['price_low_to_high', ['free', 'mid', 'high', 'unpriced']],
    ['price_high_to_low', ['high', 'mid', 'free', 'unpriced']],
    ['newest', ['high', 'mid', 'free', 'unpriced']],
  ] as const)('orders by %s with unranked listings last', (sort, expected) => {
    expect(inOrder(SHELF, sort).map((l) => l.id)).toEqual(expected);
  });

  it.each(['relevance', 'most_popular', undefined] as Array<Sort | undefined>)('keeps the order given for %s', (sort) => {
    expect(inOrder(SHELF, sort)).toBe(SHELF);
    expect(reordersListings(sort)).toBe(false);
  });
});
