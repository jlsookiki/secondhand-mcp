/**
 * Shopify storefronts
 *
 * Many resale shops (used bikes, bags, outdoor gear, phones) run on Shopify, and every
 * Shopify storefront answers the same two Ajax API endpoints: predictive search at
 * /search/suggest.json and one product at /products/<handle>.js. This adapter reads any
 * store named in SHOPIFY_STORES (comma-separated hostnames), so adding a shop needs no code.
 *
 * Predictive search returns at most 10 products a store and has no price filter, so price
 * bounds are applied to what comes back.
 */

import { convert } from 'html-to-text';
import { BaseMarketplace, CLIENT_USER_AGENT, politeFetch } from './base.js';
import { Listing, ListingDetails, SearchParams, SearchResult } from '../types.js';

/** Shopify caps predictive search at 10 results. */
const STORE_LIMIT = 10;
const REQUEST_TIMEOUT_MS = 15_000;
const HOSTNAME = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const HANDLE = /^[a-z0-9][a-z0-9_-]*$/i;

/** A product in a predictive search reply. Prices are decimal strings in the store's currency. */
interface SuggestProduct {
  handle?: string;
  title?: string;
  price?: string;
  available?: boolean;
  image?: string | null;
  vendor?: string;
}

/** `/products/<handle>.js`. Prices are integer cents. */
interface Product {
  handle?: string;
  title?: string;
  description?: string;
  vendor?: string;
  available?: boolean;
  price?: number;
  compare_at_price?: number | null;
  images?: string[];
}

/** The storefront hostnames in a SHOPIFY_STORES value; anything that is not a bare hostname is dropped. */
export function storeHosts(value: string | undefined): string[] {
  const hosts = (value ?? '').split(',').map((entry) => entry.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''));
  return [...new Set(hosts.filter((host) => HOSTNAME.test(host)))];
}

/** Listing ids name the store too, since handles are only unique within one: "shop.example.com/some-handle". */
export function listingRef(input: string, stores: string[]): { host: string; handle: string } | undefined {
  const url = URL.canParse(input) ? new URL(input) : URL.canParse(`https://${input}`) ? new URL(`https://${input}`) : undefined;
  if (!url || !stores.includes(url.hostname)) return undefined;
  const handle = url.pathname.replace(/^\/products\//, '/').match(/^\/([^/]+)\/?$/)?.[1];
  return handle && HANDLE.test(handle) ? { host: url.hostname, handle } : undefined;
}

function image(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  return url.startsWith('//') ? `https:${url}` : url.startsWith('https://') ? url : undefined;
}

export function suggestListing(product: SuggestProduct, host: string): Listing | undefined {
  const handle = product?.handle;
  const title = product?.title?.trim();
  if (!handle || !HANDLE.test(handle) || !title) return undefined;
  const price = product.price === undefined || product.price === '' ? NaN : Number(product.price);
  const priced = Number.isFinite(price) && price >= 0;
  const photo = image(product.image);
  return {
    id: `${host}/${handle}`,
    title: product.available === false ? `${title} [Sold]` : title,
    // The reply does not say which currency a store sells in, so none is claimed.
    price: priced ? price.toFixed(2) : 'Price not listed',
    ...(priced && { priceNumeric: price }),
    url: `https://${host}/products/${handle}`,
    images: photo ? [photo] : [],
    seller: product.vendor ? `${host} (${product.vendor})` : host,
    marketplace: 'shopify',
    scrapedAt: new Date().toISOString(),
  };
}

export function productDetails(product: Product, host: string, handle: string): ListingDetails {
  const cents = (value: number | null | undefined) => (typeof value === 'number' && Number.isFinite(value) ? value / 100 : undefined);
  const price = cents(product.price);
  const was = cents(product.compare_at_price);
  const description = product.description ? convert(product.description, { wordwrap: false }).trim() : '';
  return {
    id: `${host}/${handle}`,
    url: `https://${host}/products/${handle}`,
    title: product.title?.trim(),
    ...(price !== undefined && { price: price.toFixed(2), priceNumeric: price }),
    ...(price !== undefined && was !== undefined && was > price && { originalPrice: was.toFixed(2) }),
    availability: product.available === false ? 'sold' : 'available',
    images: (product.images ?? []).map(image).filter((url): url is string => url !== undefined),
    seller: product.vendor ? `${host} (${product.vendor})` : host,
    ...(description && { description }),
  };
}

export class ShopifyMarketplace extends BaseMarketplace {
  readonly name = 'shopify';
  readonly displayName = 'Shopify stores';
  readonly requiresAuth = false;

  constructor(readonly stores: string[] = storeHosts(process.env.SHOPIFY_STORES)) {
    super();
  }

  async search(params: SearchParams): Promise<SearchResult> {
    if (this.stores.length === 0) return this.createError('No Shopify stores configured; set SHOPIFY_STORES to a comma-separated list of store hostnames');

    const replies = await Promise.allSettled(this.stores.map((host) => this.searchStore(host, params)));
    const listings = replies.flatMap((reply) => (reply.status === 'fulfilled' ? reply.value : []));
    const failures = replies.flatMap((reply, index) => (reply.status === 'rejected' ? [`${this.stores[index]}: ${reply.reason}`] : []));

    if (failures.length === this.stores.length) return this.createError(`Shopify search failed: ${failures.join('; ')}`);
    return {
      marketplace: this.name,
      success: true,
      listings: listings.slice(0, params.limit ?? 20),
      ...(failures.length > 0 && { note: `Some stores failed: ${failures.join('; ')}` }),
    };
  }

  private async searchStore(host: string, params: SearchParams): Promise<Listing[]> {
    const url = new URL(`https://${host}/search/suggest.json`);
    url.searchParams.set('q', params.query);
    url.searchParams.set('resources[type]', 'product');
    url.searchParams.set('resources[limit]', String(STORE_LIMIT));
    if (!params.showSold) url.searchParams.set('resources[options][unavailable_products]', 'hide');

    const body = (await this.json(url)) as { resources?: { results?: { products?: SuggestProduct[] } } } | undefined;
    const products = body?.resources?.results?.products;
    if (!Array.isArray(products)) throw new Error('unexpected search reply');
    return products
      .map((product) => suggestListing(product, host))
      .filter((listing): listing is Listing => listing !== undefined)
      .filter((listing) => inPriceRange(listing.priceNumeric, params));
  }

  async getListingDetails(input: string): Promise<ListingDetails> {
    const ref = listingRef(input, this.stores);
    if (!ref) throw new Error('Shopify listing IDs look like "store.example.com/product-handle", for a store named in SHOPIFY_STORES; a product URL also works');

    const product = (await this.json(new URL(`https://${ref.host}/products/${ref.handle}.js`))) as Product | undefined;
    if (!product || product.handle !== ref.handle) throw new Error(`Shopify listing ${ref.host}/${ref.handle} not found`);
    return productDetails(product, ref.host, ref.handle);
  }

  private async json(url: URL): Promise<unknown> {
    const response = await politeFetch(url, { headers: { Accept: 'application/json', 'User-Agent': CLIENT_USER_AGENT }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`returned ${response.status}`);
    return response.json();
  }
}

function inPriceRange(price: number | undefined, params: SearchParams): boolean {
  if (params.minPrice === undefined && params.maxPrice === undefined) return true;
  return price !== undefined && price >= (params.minPrice ?? 0) && price <= (params.maxPrice ?? Infinity);
}
