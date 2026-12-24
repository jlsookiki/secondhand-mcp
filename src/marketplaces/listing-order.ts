import { Listing, Sort } from '../types.js';

type Rank = (listing: Listing) => number | undefined;

const listedTime: Rank = ({ listedAt }) => (listedAt ? Date.parse(listedAt) : undefined);

const amount: Rank = ({ price, priceNumeric }) => (/^free$/i.test(price) ? 0 : priceNumeric);

/** Lowest rank first. */
const RANKS: Partial<Record<Sort, Rank>> = {
  price_low_to_high: amount,
  price_high_to_low: (listing) => negated(amount(listing)),
  newest: (listing) => negated(listedTime(listing)),
};

export function reordersListings(sort: Sort | undefined): boolean {
  return sort !== undefined && RANKS[sort] !== undefined;
}

/** Listings in the order asked for, any without a price or date last; other sorts keep the order given. */
export function inOrder(listings: Listing[], sort: Sort | undefined): Listing[] {
  const rank = sort && RANKS[sort];
  if (!rank) return listings;
  return [...listings].sort((a, b) => compareRanks(rank(a), rank(b)));
}

function compareRanks(a: number | undefined, b: number | undefined): number {
  if (a === undefined || b === undefined) return Number(a === undefined) - Number(b === undefined);
  return a - b;
}

function negated(value: number | undefined): number | undefined {
  return value === undefined ? undefined : -value;
}
