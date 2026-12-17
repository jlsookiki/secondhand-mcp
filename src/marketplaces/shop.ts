/**
 * Shop (every Shopify store at once)
 *
 * Shopify runs a public MCP server at https://mcp.shop.com/ whose search_catalog tool
 * searches products across all Shopify merchants, the index behind the Shop app. Search
 * needs no account or key, keeps no session, and takes a `condition: ["secondhand"]`
 * filter, which this adapter always sends. https://shop.dev/docs/quickstart
 *
 * Merchants decide what counts as secondhand, so rentals and "second-hand" new stock
 * show up alongside used goods.
 */

import { BaseMarketplace, politeFetch } from './base.js';
import { Listing, SearchParams, SearchResult } from '../types.js';

const ENDPOINT = 'https://mcp.shop.com/';
const PROTOCOL_VERSION = '2026-07-28';
/** search_catalog rejects a limit above 50. */
const MAX_LIMIT = 50;
const REQUEST_TIMEOUT_MS = 20_000;

interface Money {
  amount?: number;
  currency?: string;
}

interface Product {
  id?: string;
  title?: string;
  media?: { type?: string; url?: string }[];
  options?: unknown[];
  variants?: {
    price?: Money;
    url?: string;
    availability?: { available?: boolean };
    seller?: { name?: string; url?: string };
  }[];
}

interface CatalogDocument {
  products?: Product[];
  messages?: { type?: string; content?: string }[];
  pagination?: { total_count?: number };
}

/** Amounts are integers in the currency's minor units: 6400 CAD is 64.00, 6400 JPY is 6400. */
function money({ amount, currency }: Money): { text: string; value: number; currency: string } | undefined {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || !currency) return undefined;
  try {
    const format = new Intl.NumberFormat('en-US', { style: 'currency', currency });
    const value = amount / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2);
    return { text: format.format(value), value, currency };
  } catch {
    return undefined; // a currency code Intl does not know
  }
}

/** The arguments for search_catalog. Price bounds go out in minor units and Shop applies them in USD. */
export function catalogQuery(params: SearchParams): Record<string, unknown> {
  const price = {
    ...(params.minPrice !== undefined && { min: Math.round(params.minPrice * 100) }),
    ...(params.maxPrice !== undefined && { max: Math.round(params.maxPrice * 100) }),
  };
  return {
    query: params.query,
    // ponytail: US shoppers only, like the rest of the server; make it a setting if someone asks.
    context: { address_country: 'US', currency: 'USD' },
    filters: { condition: ['secondhand'], ...(Object.keys(price).length > 0 && { price }) },
    pagination: { limit: Math.min(Math.max(params.limit ?? 20, 1), MAX_LIMIT) },
  };
}

export function productListing(product: Product): Listing | undefined {
  const variant = product?.variants?.[0];
  const title = product?.title?.trim();
  // The variant URL carries Shop's own tracking query and is kept exactly as returned, as Shop asks.
  if (!product?.id || !title || !variant?.url?.startsWith('https://')) return undefined;
  const price = variant.price ? money(variant.price) : undefined;
  const images = (product.media ?? []).flatMap((item) => (item.type === 'image' && item.url?.startsWith('https://') ? [item.url] : []));
  return {
    id: product.id,
    title: variant.availability?.available === false ? `${title} [Sold]` : title,
    price: price?.text ?? 'Price not listed',
    ...(price && { priceNumeric: price.value, currency: price.currency }),
    url: variant.url,
    images,
    ...(variant.seller?.name && { seller: variant.seller.name.trim() }),
    marketplace: 'shop',
    scrapedAt: new Date().toISOString(),
    ...((product.options?.length ?? 0) > 0 && { hasOptions: true }),
  };
}

export class ShopMarketplace extends BaseMarketplace {
  readonly name = 'shop';
  readonly displayName = 'Shop (all Shopify stores)';
  readonly requiresAuth = false;

  async search(params: SearchParams): Promise<SearchResult> {
    try {
      const response = await politeFetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'MCP-Protocol-Version': PROTOCOL_VERSION,
          'Mcp-Method': 'tools/call',
          'Mcp-Name': 'search_catalog',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'search_catalog',
            arguments: { catalog: catalogQuery(params) },
            _meta: {
              'io.modelcontextprotocol/protocolVersion': PROTOCOL_VERSION,
              'io.modelcontextprotocol/clientInfo': { name: 'secondhand-mcp', version: '0.8.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const body = (await response.json().catch(() => undefined)) as
        | { error?: { message?: string }; result?: { isError?: boolean; structuredContent?: CatalogDocument } }
        | undefined;
      if (body?.error) return this.createError(`Shop search failed: ${body.error.message ?? response.status}`);
      const document = body?.result?.structuredContent;
      if (!response.ok || body?.result?.isError || !Array.isArray(document?.products)) {
        return this.createError(`Shop search failed: returned ${response.status}`);
      }

      const warnings = (document.messages ?? []).flatMap((message) => (message.type === 'warning' && message.content ? [message.content] : []));
      return {
        marketplace: this.name,
        success: true,
        listings: document.products
          .filter((product) => params.showSold || product.variants?.[0]?.availability?.available !== false)
          .map(productListing)
          .filter((listing): listing is Listing => listing !== undefined),
        ...(typeof document.pagination?.total_count === 'number' && { totalFound: document.pagination.total_count }),
        ...(warnings.length > 0 && { note: warnings.join(' ') }),
      };
    } catch (error) {
      return this.createError(`Shop search failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
