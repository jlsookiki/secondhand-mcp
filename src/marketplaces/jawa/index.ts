/**
 * Jawa (jawa.gg) marketplace implementation
 *
 * Jawa is a marketplace for used PC hardware. It has no public API, so this reads the JSON
 * its search and product pages embed. No credentials or browser needed. Prices are USD.
 */

import { BaseMarketplace, politeFetch } from '../base.js';
import { Listing, ListingDetails, SearchParams, SearchResult } from '../../types.js';
import { listingIdFrom, productDetails, productId, summaryListing } from './parse.js';
import { PAGE_SIZE, searchQuery } from './query.js';
import { Product, SearchData, pageData } from './wire.js';

const SITE = 'https://www.jawa.gg';
const MAX_PAGES = 5;
const MAX_RESULTS = PAGE_SIZE * MAX_PAGES;
const REQUEST_TIMEOUT_MS = 20_000;

export class JawaMarketplace extends BaseMarketplace {
  readonly name = 'jawa';
  readonly displayName = 'Jawa';
  readonly requiresAuth = false;

  async search(params: SearchParams): Promise<SearchResult> {
    const limit = Math.min(params.limit ?? 20, MAX_RESULTS);
    const offset = params.offset ?? 0;
    const firstPage = Math.floor(offset / PAGE_SIZE) + 1;
    const listings: Listing[] = [];
    const seen = new Set<string>();
    let totalFound: number | undefined;

    try {
      for (let page = firstPage; page < firstPage + MAX_PAGES && listings.length < limit; page++) {
        const data = pageData<SearchData>(await this.page(`/shop/search?${searchQuery(params, page)}`), 'search');
        if (!data || !Array.isArray(data.products)) throw new Error('Jawa returned an unexpected search page');

        totalFound ??= typeof data.total === 'number' ? data.total : undefined;
        const rows = page === firstPage ? data.products.slice(offset % PAGE_SIZE) : data.products;
        for (const row of rows) {
          const listing = row ? summaryListing(row) : undefined;
          if (!listing || seen.has(listing.id) || listings.length >= limit) continue;
          seen.add(listing.id);
          listings.push(listing);
        }
        if (data.products.length < PAGE_SIZE) break;
      }
    } catch (failure) {
      if (listings.length === 0) return this.createError(`Jawa search failed: ${failure}`);
      return { marketplace: this.name, success: true, listings, totalFound, note: `Later pages failed: ${failure}` };
    }

    return { marketplace: this.name, success: true, listings, totalFound };
  }

  async getListingDetails(input: string): Promise<ListingDetails> {
    const id = listingIdFrom(input);
    if (!id) throw new Error('Jawa listing IDs are numbers; a jawa.gg/product/ URL also works');

    const product = pageData<Product>(await this.page(`/product/${id}`), 'listings-product');
    if (!product || productId(product) !== id) throw new Error(`Jawa listing ${id} not found`);
    return productDetails(product, id);
  }

  private async page(path: string): Promise<string> {
    const response = await politeFetch(new URL(path, SITE), {
      headers: { Accept: 'text/html' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Jawa returned ${response.status}`);
    return response.text();
  }
}
