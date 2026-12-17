import { Tool } from '@modelcontextprotocol/sdk/types.js';

import { listMarketplaceNames } from '../marketplaces/index.js';

// Every tool only reads marketplace data. Nothing here can message a seller,
// make an offer, or buy anything.
const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

type AnnotatedTool = Tool & {
  annotations?: { title?: string } & Partial<typeof READ_ONLY>;
};

/** Built per request, because the marketplace list only exists once the server has registered them. */
export function toolDefinitions(): AnnotatedTool[] {
  return [
    {
      name: 'search_marketplace',
      description: `Search live listings on secondhand marketplaces by keyword. Marketplaces: ${listMarketplaceNames().join(', ')}. Returns up to \`limit\` listings with id, title, price, location, seller and a thumbnail; call get_listing_details with an id for the description, every photo and shipping. Requirements: Facebook Marketplace needs no credentials but is local, so pass \`location\` as "City, ST"; eBay needs EBAY_CLIENT_ID and EBAY_CLIENT_SECRET in the server environment; Depop needs Chrome or Chromium on the machine; SidelineSwap (used sporting gear), Play It Again Sports (sporting goods store inventory), Geartrade (used outdoor gear), Jawa (used PC hardware), OfferUp (local listings near where the server runs; location is ignored), KSL Classifieds (Utah-area local classifieds), AbeBooks (used books) and Shopify stores (the storefronts named in SHOPIFY_STORES) are opt-in and run only when named in MARKETPLACES. Behavior: read-only, no login, no purchases. Facebook may rate-limit repeated searches from one IP, and results for a query are cached for 90 seconds. Errors: a marketplace that fails returns success:false with the reason instead of throwing; an unknown marketplace name lists the valid ones; an empty result usually means the query was too specific, so widen the keywords or drop a price bound before concluding nothing exists. Not for: buying, messaging sellers, saved searches, or new-retail catalogs.`,
      annotations: { title: 'Search Marketplace', ...READ_ONLY },
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query (e.g., "stroller", "iPhone 14", "vintage couch")'
          },
          marketplace: {
            type: 'string',
            description: `Marketplace to search. Options: ${listMarketplaceNames().join(', ')}, or "all" to search all marketplaces`,
            default: 'facebook'
          },
          location: {
            type: 'string',
            description: 'City and state for Facebook Marketplace searches, as "City, ST" — e.g. "Austin, TX", "Portland, OR". Resolve neighborhoods, ZIP codes, metro areas and "near me" to a city and state before calling; a bare city name is ambiguous and may return the wrong state. Non-US: pass city and country. Facebook only — other marketplaces ignore it.',
            default: 'san francisco'
          },
          radiusMiles: {
            type: 'number',
            description: 'How far around the location to search, in miles (default 25, max 500). Facebook only. Widen it for a metro area or a rural town.',
            default: 25
          },
          maxPrice: {
            type: 'number',
            description: 'Maximum price filter (optional). Play It Again Sports applies it to US stores only.'
          },
          minPrice: {
            type: 'number',
            description: 'Minimum price filter (optional). Play It Again Sports applies it to US stores only.'
          },
          limit: {
            type: 'number',
            description: 'Maximum number of results to return (default: 20). eBay paginates automatically to fetch more than 200 (eBay caps offset + limit at 10,000).',
            default: 20
          },
          offset: {
            type: 'number',
            description: 'Starting result offset for pagination (default: 0). eBay, SidelineSwap, Play It Again Sports, Geartrade, Jawa and AbeBooks; other marketplaces ignore it.',
            default: 0
          },
          showSold: {
            type: 'boolean',
            description: 'Include sold/unavailable items in results (default: false)',
            default: false
          },
          includeImages: {
            type: 'boolean',
            description: 'Include full image URLs in results (default: false). Use get_listing_details for full photos.',
            default: false
          },
          sort: {
            type: 'string',
            description: 'Sort order (Poshmark, SidelineSwap, Play It Again Sports, Jawa). Depop: price sorts only. Geartrade: relevance and price only. Options: relevance, newest, most_popular, price_low_to_high, price_high_to_low',
            default: 'relevance'
          },
          condition: {
            type: 'string',
            description: 'Item condition filter. eBay: new or used only; a finer grade counts as used. Poshmark: new (with tags), like_new, good, fair. SidelineSwap and Play It Again Sports: new, used. Geartrade: new, excellent, good, fair, used. Jawa: new, like_new, good, fair (as-is / for parts), used. Use "any" for no filter.',
          },
          category: {
            type: 'string',
            description: 'Product category. SidelineSwap: numeric category ID, e.g. 110030 for goalie masks. Jawa: numeric category ID, e.g. 6 for GPUs. Geartrade: exact product type, e.g. Alpine Skis w/ Bindings. Poshmark: use underscore-separated names like Jackets_&_Coats, Dresses, Shoes, Accessories, etc.',
          },
          brand: {
            type: 'string',
            description: 'Filter by brand (Poshmark, Geartrade). e.g. "Nike", "Levi\'s", "Gucci"',
          },
          department: {
            type: 'string',
            description: 'Department (Poshmark only), added to the search words. Options: Women, Men, Kids',
          },
          sizes: {
            type: 'array',
            items: { type: 'string' },
            description: 'Filter by sizes (Poshmark, Geartrade). Example: ["S", "M", "L"] or ["US 9", "US 10"]',
          },
          colors: {
            type: 'array',
            items: { type: 'string' },
            description: 'Filter by colors (Poshmark only). Options: black, white, red, blue, green, yellow, orange, pink, purple, brown, grey, cream, multi, silver, gold',
          }
        },
        required: ['query']
      }
    },
    {
      name: 'get_listing_details',
      description: 'Get one listing in full using an id from search_marketplace or from a marketplace URL: description, every photo, location, seller and shipping options. An eBay listing sold in several options also lists what they differ by, their price range and a few options with their own price and link. Photos: by default (imageMode:"urls") you get direct full-resolution CDN image URLs to fetch yourself, which is the most reliable option because some CDNs block server-side fetches. Set imageMode:"inline" (or includeImages:true) to have the server fetch the photos and return them as base64 image blocks; if that fetch is blocked the server falls back to URLs. Use imageSize to trade resolution for payload and maxImages to cap the count. Requirements: the same as search_marketplace for that marketplace. Behavior: read-only, one listing per call, no login. Errors: a listing that has been removed, or an id from the wrong marketplace, returns an error message rather than a partial listing. Not for: searching (use search_marketplace) or fetching many listings at once.',
      annotations: { title: 'Get Listing Details', ...READ_ONLY },
      inputSchema: {
        type: 'object',
        properties: {
          listingId: {
            type: 'string',
            description: 'The listing ID (from search results or a marketplace URL), sent as text. eBay also takes a listing link or a Share link (ebay.us, ebay.io).'
          },
          marketplace: {
            type: 'string',
            description: 'Which marketplace the listing is from (default: facebook). Can be left out for an eBay link or an id prefixed like "ebay:123".',
            default: 'facebook'
          },
          imageMode: {
            type: 'string',
            enum: ['urls', 'inline'],
            description: 'How photos are returned. "urls" (default): direct full-resolution CDN image URLs for you to fetch yourself — most reliable, bypasses CDN blocking of server-side fetches, defaults to full resolution. "inline": server fetches every photo and returns them as base64 image blocks in this one call; if the server fetch is blocked it automatically falls back to returning the URLs.',
            default: 'urls'
          },
          includeImages: {
            type: 'boolean',
            description: 'Deprecated alias for imageMode:"inline". If true and imageMode is unset, photos are fetched server-side and returned inline as base64.',
            default: false
          },
          imageSize: {
            type: 'string',
            enum: ['thumb', 'standard', 'full'],
            description: 'Resolution for eBay images: thumb (~400px), standard (~800px), full (~1600px). Defaults to full for imageMode "urls" and standard for "inline". Non-eBay images are returned as-is.',
          },
          maxImages: {
            type: 'number',
            description: 'Cap the number of photos returned (default: all). Use to keep the response small for listings with many photos.'
          },
          options: {
            type: 'object',
            additionalProperties: { type: 'array', items: { type: 'string' } },
            description: 'eBay only. For a listing sold in several options (sizes, colours): the shopper\'s choice, by the option names the listing shows, any listed value matching, e.g. {"Size": ["L"]} or {"Color": ["Navy"], "Size": ["M", "L"]}. Returns the matching options with their prices. Without it, a few options are shown.'
          }
        },
        required: ['listingId']
      }
    },
    {
      name: 'list_marketplaces',
      description: 'List the marketplaces this server can search right now, with each one\'s display name, whether it needs credentials, and whether it is currently reachable. Call it once when a search fails with an unknown-marketplace error or before offering a marketplace the user did not name. Behavior: read-only, no arguments, no network calls beyond a health check. Not for: searching or fetching listings.',
      annotations: { title: 'List Marketplaces', ...READ_ONLY },
      inputSchema: {
        type: 'object',
        properties: {}
      }
    },
    // `search` and `fetch` follow the ChatGPT Deep Research tool contract:
    // exact names, a single string argument each, JSON result shapes
    // { results: [{ id, title, text, url }] } and { id, title, text, url, metadata }.
    // https://developers.openai.com/api/docs/guides/deep-research
    {
      name: 'search',
      description: 'Search every available secondhand marketplace at once with a single query string, following the ChatGPT deep research tool contract. Returns results whose ids (marketplace:listingId) can be passed to the fetch tool. Behavior: read-only; Facebook results use the server\'s default location because this contract carries no location, so prefer search_marketplace when a place matters. Not for: filtered or local searches.',
      annotations: { title: 'Search', ...READ_ONLY },
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query string'
          }
        },
        required: ['query']
      }
    },
    {
      name: 'fetch',
      description: 'Fetch one listing in full for an id returned by the search tool, following the ChatGPT deep research tool contract. Id format: marketplace:listingId (for example "facebook:12345" or "ebay:v1|123|456"). Behavior: read-only. Errors: an id without the marketplace prefix, or for a removed listing, returns an error message. Not for: ids from search_marketplace, which take get_listing_details.',
      annotations: { title: 'Fetch', ...READ_ONLY },
      inputSchema: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            description: 'Result ID from the search tool (format: marketplace:listingId)'
          }
        },
        required: ['id']
      }
    }
  ];
}
