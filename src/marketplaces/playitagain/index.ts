/**
 * Play It Again Sports marketplace implementation
 *
 * Reads the product data embedded in playitagainsports.com's public search and product pages.
 * No credentials or browser needed. Prices are in the store's own currency (USD or CAD), before shipping and tax.
 */

import { BaseMarketplace } from '../base.js';
import { Listing, ListingDetails, SearchParams, SearchResult } from '../../types.js';
import { isInStock, pageData, productDetails, productPath, resultCount, SITE, summaryListing } from './parse.js';
import { hasListingFilters, matchesFilters, searchUrl } from './query.js';
import { isProduct, isSearchPage } from './wire.js';

const STOREFRONT_PAGE_SIZE = 12;
const MAX_PAGES = 10;
const DEFAULT_LIMIT = 20;
const REQUEST_TIMEOUT_MS = 20_000;
export const SEARCH_DEADLINE_MS = 45_000;
const STOREFRONT_COUNT_CAP = 10_000;

export class PlayItAgainMarketplace extends BaseMarketplace {
  readonly name = 'playitagain';
  readonly displayName = 'Play It Again Sports';
  readonly requiresAuth = false;

  async search(params: SearchParams): Promise<SearchResult> {
    const limit = params.limit ?? DEFAULT_LIMIT;
    const offset = params.offset ?? 0;
    const deadline = AbortSignal.timeout(SEARCH_DEADLINE_MS);
    const matches: Listing[] = [];
    const seen = new Set<string>();
    let count: number | undefined;
    let checked = 0;
    let reachedEnd = false;

    try {
      for (let page = 1; page <= MAX_PAGES && matches.length < offset + limit; page++) {
        const data = pageData(await this.get(searchUrl(params, page), deadline));
        if (!isSearchPage(data)) {
          throw new Error('Play It Again Sports returned an unexpected search page');
        }

        count ??= resultCount(data.searchResultsCount);
        const seenBefore = seen.size;
        const fresh = unseenListings(readProducts(data.searchProducts), seen);
        matches.push(...fresh.filter((listing) => matchesFilters(listing, params)));

        const lastPage = data.searchProducts.length < (data.searchProductsPerPage ?? STOREFRONT_PAGE_SIZE);
        checked += data.searchProducts.length;
        reachedEnd = lastPage || seen.size === seenBefore;
        if (reachedEnd) break;
      }
    } catch (error) {
      const listings = matches.slice(offset, offset + limit);
      if (listings.length === 0) return this.createError(`Play It Again Sports search failed: ${error}`);
      return { marketplace: this.name, success: true, listings, note: `Later pages failed: ${error}` };
    }

    const listings = matches.slice(offset, offset + limit);
    const ranOutOfPages = !reachedEnd && matches.length < offset + limit;
    return {
      marketplace: this.name,
      success: true,
      listings,
      totalFound: totalFound(count, params),
      note: ranOutOfPages ? pageLimitNote(checked, count) : undefined,
    };
  }

  async getListingDetails(input: string): Promise<ListingDetails> {
    const path = productPath(input);
    if (!path) {
      throw new Error('Play It Again Sports listing IDs are product paths from search; a playitagainsports.com product URL also works');
    }

    const details = productDetails(await this.get(new URL(path, SITE)), path);
    if (!details) throw new Error(`Play It Again Sports listing ${path} not found`);
    return details;
  }

  private async get(url: URL, deadline?: AbortSignal): Promise<string> {
    const timeouts = [AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...(deadline ? [deadline] : [])];
    const response = await fetch(url, { headers: { Accept: 'text/html' }, signal: AbortSignal.any(timeouts) });
    if (!response.ok) throw new Error(`Play It Again Sports returned ${response.status}`);
    return response.text();
  }
}

/** For a search that ran out of pages: what it covered, unless that was everything. */
export function pageLimitNote(checked: number, count: number | undefined): string | undefined {
  if (count !== undefined && count <= checked) return undefined;
  return `Only the first ${checked} products were checked, and there are more. More specific search words can reach the rest.`;
}

/** The storefront counts the whole query and stops counting at 10,000, so only an uncapped, unfiltered count is the total. */
export function totalFound(count: number | undefined, params: SearchParams): number | undefined {
  if (count === undefined || count >= STOREFRONT_COUNT_CAP || hasListingFilters(params)) return undefined;
  return count;
}

interface ReadProduct {
  listing: Listing;
  inStock: boolean;
}

function readProducts(rows: unknown[]): ReadProduct[] {
  const products = rows.filter(isProduct).flatMap((product) => {
    const listing = summaryListing(product);
    return listing ? [{ listing, inStock: isInStock(product) }] : [];
  });
  if (rows.length > 0 && products.length === 0) throw new Error('none of the results could be read');
  return products;
}

function unseenListings(products: ReadProduct[], seen: Set<string>): Listing[] {
  const listings: Listing[] = [];
  for (const { listing, inStock } of products) {
    if (seen.has(listing.id)) continue;
    seen.add(listing.id);
    if (inStock) listings.push(listing);
  }
  return listings;
}
