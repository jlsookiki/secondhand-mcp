[![MseeP.ai Security Assessment Badge](https://mseep.net/pr/jlsookiki-secondhand-mcp-badge.png)](https://mseep.ai/app/jlsookiki-secondhand-mcp)
[![Verified on MseeP](https://mseep.ai/badge.svg)](https://mseep.ai/app/3c5664f0-af0e-47f3-8027-de49f25cad5c)

# Secondhand MCP

A [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server that lets AI assistants search secondhand marketplaces. Search Facebook Marketplace, eBay, Depop, and Poshmark for used and secondhand items — filter by price, category, condition, size, and color, then get full listing details with photos, descriptions, and seller info.

Works with Claude Desktop, Claude Code, Cursor, and other clients that run MCP servers locally.

> [!TIP]
> **Using ChatGPT? This one won't work there.**
>
> It runs on your computer, so it only works where your computer is — Claude Desktop, Claude Code, Cursor. [Secondhand MCP Cloud](https://secondhandmcp.com) is the same search, always on, so whichever assistant you actually use can reach it. Free tier, no card.

| | This repo | [Cloud](https://secondhandmcp.com) |
|---|---|---|
| Claude Desktop, Code, Cursor | ✅ | ✅ |
| ChatGPT, Claude, and other assistants | — | ✅ |
| Searching from your phone | — | ✅ |
| Chrome running in the background | needed | not needed |
| Price | free, forever | free tier, then $4.99 |

## Supported Marketplaces

| Marketplace | Auth Required | Notes |
|-------------|---------------|-------|
| Facebook Marketplace | No | Location-based search |
| eBay | Yes (API keys) | Official Browse API |
| Depop | No | Requires Chrome installed |
| Poshmark | No | No browser needed |
| SidelineSwap | No | Used sporting gear; opt-in via `MARKETPLACES` |
| Jawa | No | Used PC hardware (jawa.gg); opt-in via `MARKETPLACES` |
| OfferUp | No | Local listings near where the server runs; opt-in via `MARKETPLACES` |
| KSL Classifieds | No | Local classifieds for Utah and its neighbors; opt-in via `MARKETPLACES` |
| AbeBooks | No | Used and rare books; opt-in via `MARKETPLACES` |
| Shopify stores | No | Any Shopify storefront named in `SHOPIFY_STORES`; opt-in via `MARKETPLACES` |
| Play It Again Sports | No | New and used sporting goods from store inventory; opt-in via `MARKETPLACES` |
| Geartrade | No | Used outdoor and ski gear; opt-in via `MARKETPLACES` |

## Setup

### Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "secondhand": {
      "command": "npx",
      "args": ["-y", "secondhand-mcp"],
      "env": {
        "EBAY_CLIENT_ID": "your-ebay-client-id",
        "EBAY_CLIENT_SECRET": "your-ebay-client-secret",
        "EBAY_MARKETPLACE_ID": "EBAY_US"
      }
    }
  }
}
```

### Claude Code

Add to `~/.claude/.mcp.json`:

```json
{
  "mcpServers": {
    "secondhand": {
      "command": "npx",
      "args": ["-y", "secondhand-mcp"],
      "env": {
        "EBAY_CLIENT_ID": "your-ebay-client-id",
        "EBAY_CLIENT_SECRET": "your-ebay-client-secret",
        "EBAY_MARKETPLACE_ID": "EBAY_US"
      }
    }
  }
}
```

eBay and Depop are optional — if eBay API keys are missing or Chrome isn't installed, that marketplace is automatically disabled and the rest still work.

### Depop / Chrome Requirement

Depop requires a headless browser. If **Google Chrome or Chromium** is installed on your system, it is automatically enabled — no config needed. If Chrome isn't found, it is silently skipped.

On macOS, the first time you search Depop, you may see a system prompt asking to allow Node.js to control Chrome. This is expected — puppeteer needs to launch Chrome in headless mode. Allow it once and it won't ask again.

The browser runs invisibly in the background and only launches when you actually search Depop.

## Configuration

### Choosing Marketplaces

By default Facebook, eBay, Depop and Poshmark are enabled. To choose which are active, set the `MARKETPLACES` env var (comma-separated):

```json
{
  "env": {
    "MARKETPLACES": "facebook,ebay"
  }
}
```

Valid values: `facebook`, `ebay`, `depop`, `poshmark`, `sidelineswap`, `playitagain`, `geartrade`, `jawa`, `offerup`, `ksl`, `abebooks`, `shopify`, `shop`, `thriftbooks`

SidelineSwap, Play It Again Sports, Geartrade, Jawa, OfferUp, KSL Classifieds, AbeBooks, Shopify stores, Shop and ThriftBooks are only enabled when listed here.

`shopify` also needs `SHOPIFY_STORES`, a comma-separated list of storefront hostnames to search, for example `SHOPIFY_STORES=www.theproscloset.com,shop.rebag.com`. Any store built on Shopify works without code changes.

Requests to every marketplace are started at least one second apart per site, so a run of searches does not get the server throttled. Set `REQUEST_GAP_MS` to change the gap, or to `0` to turn it off.

If a marketplace still answers that it is being asked too often (HTTP 429 or 503, or the AbeBooks browser check), the server backs off from that site alone: the next request waits one second, and the wait doubles with each throttled reply in a row, up to a minute. A site's `Retry-After` is honored, and the first normal reply clears the wait. A wait longer than five seconds fails the search with a message saying when to try again. Set `REQUEST_BACKOFF_MS` to change the starting wait, or to `0` to turn this off.

`shop` searches every Shopify store at once through Shopify's public Shop catalog, limited to products merchants mark as secondhand. It needs no account or key. Merchants apply that label loosely, so rentals appear among the results, and it returns one page of up to 50.

`thriftbooks` reads the 50 most popular matches for a query, which is all the ThriftBooks search page serves; price bounds, condition and price sorting apply within those. Listing details show the copy ThriftBooks offers first in each format and condition, with its price.

### eBay API Keys

eBay uses the official [Browse API](https://developer.ebay.com/api-docs/buy/browse/overview.html). You need a free eBay developer account:

1. Create an account at [developer.ebay.com](https://developer.ebay.com)
2. Create an application to get a Client ID and Client Secret
3. Add them to your MCP config as `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET`

### eBay Marketplace / Region

By default the server targets the **US** eBay site. To search a different regional marketplace, set the `EBAY_MARKETPLACE_ID` environment variable:

```json
{
  "env": {
    "EBAY_MARKETPLACE_ID": "EBAY_DE"
  }
}
```

Common values:

| Value | Site |
|-------|------|
| `EBAY_US` | ebay.com (default) |
| `EBAY_DE` | ebay.de |
| `EBAY_GB` | ebay.co.uk |
| `EBAY_AU` | ebay.com.au |
| `EBAY_FR` | ebay.fr |
| `EBAY_IT` | ebay.it |
| `EBAY_ES` | ebay.es |
| `EBAY_CA` | ebay.ca |

The full list is available in the [eBay API docs](https://developer.ebay.com/api-docs/static/rest-request-components.html#marketpl).

## Tools

### `search_marketplace`

Search for items across marketplaces.

| Parameter | Required | Default | Description |
|-----------|----------|---------|-------------|
| `query` | Yes | | Search terms |
| `marketplace` | No | `facebook` | `facebook`, `ebay`, `depop`, `poshmark`, `sidelineswap`, `playitagain`, `geartrade`, `jawa`, `offerup`, `ksl`, `abebooks`, `shopify`, `shop`, `thriftbooks`, or `all` |
| `location` | No | `san francisco` | City to search in (Facebook only) |
| `radiusMiles` | No | `25` | Search radius in miles, up to 500 (Facebook only) |
| `maxPrice` | No | | Maximum price (Play It Again Sports: US stores only) |
| `minPrice` | No | | Minimum price (Play It Again Sports: US stores only) |
| `limit` | No | `20` | Max results |
| `showSold` | No | `false` | Include sold items (Facebook, SidelineSwap, Jawa) |
| `includeImages` | No | `false` | Include image URLs in output |
| `sort` | No | `relevance` | Sort order (Poshmark, SidelineSwap, Play It Again Sports, Jawa; Depop: price sorts only; Geartrade: relevance and price only): `relevance`, `newest`, `most_popular`, `price_low_to_high`, `price_high_to_low` |
| `condition` | No | | Item condition. eBay: `new` or `used` only; a finer grade counts as used. Poshmark: `new` (with tags), `like_new`, `good`, `fair`. SidelineSwap and Play It Again Sports: `new`, `used`. Geartrade: `new`, `excellent`, `good`, `fair`, `used`. Jawa: `new`, `like_new`, `good`, `fair` (as-is / for parts), `used` |
| `category` | No | | Product category. SidelineSwap: numeric ID, e.g. `110030` (goalie masks). Jawa: numeric ID, e.g. `6` (GPUs), `1` (CPUs), `28` (gaming PCs). Geartrade: exact product type, e.g. `Alpine Skis w/ Bindings`. Poshmark: `Jackets_&_Coats`, `Dresses`, `Shoes`, `Accessories`, etc. |
| `brand` | No | | Brand filter (Poshmark, Geartrade): e.g. `"Nike"`, `"Levi's"`, `"Gucci"` |
| `department` | No | | Department (Poshmark only, added to the search words): `Women`, `Men`, `Kids` |
| `sizes` | No | | Size filter (Poshmark, Geartrade): e.g. `["S", "M", "L"]` or `["US 9", "US 10"]` |
| `colors` | No | | Color filter (Poshmark only): `black`, `white`, `red`, `blue`, `green`, `yellow`, `orange`, `pink`, `purple`, `brown`, `grey`, `cream`, `multi`, `silver`, `gold` |

**Data returned per marketplace:**

| Field | Facebook | eBay | Depop | Poshmark |
|-------|----------|------|-------|----------|
| Title | Yes | Yes | Yes | Yes |
| Price | Yes | Yes | Yes | Yes |
| Location | City | City, State | — | — |
| Condition | — | Yes | — | Yes |
| Photo count | 1 thumbnail | 1 thumbnail | 1 thumbnail | 1 thumbnail |
| Seller | Yes | Yes | — | Yes |
| Shipping cost | — | Cheapest, with delivered total | — | — |

### `get_listing_details`

Get full details for a specific listing using an ID from search results.

| Parameter | Required | Default | Description |
|-----------|----------|---------|-------------|
| `listingId` | Yes | | Listing ID from search results; for eBay also a listing link or a Share link (`ebay.us`, `ebay.io`) |
| `marketplace` | No | `facebook` | `facebook`, `ebay`, `depop`, `poshmark`, `sidelineswap`, `playitagain`, `geartrade`, `jawa`, `ksl`, or `shopify`; not needed for an eBay link or an id like `ebay:123` |
| `options` | No | | eBay only: the options wanted from a listing sold in several, e.g. `{"Size": ["L"]}` |

**Data returned per marketplace:**

| Field | Facebook | eBay | Depop | Poshmark |
|-------|----------|------|-------|----------|
| Title and price | Yes, with the price before a drop | — | — | — |
| Condition | Yes | — | — | — |
| Date listed | Yes | — | — | — |
| Sold or pending | Yes | — | — | — |
| Description | Yes | Yes | Yes | Yes |
| All photos | Yes | Yes | Yes | Yes |
| Location | City | City, State, Country | — | — |
| Seller | Name | Username | Username | Username |
| Brand | — | — | Yes | — |
| Delivery types | Yes | — | — | — |
| Shipping | Yes/No | Cost per service | Yes/No | Always included |

An eBay listing sold in several options (sizes, colours) also shows what the options differ by, every value they come in, the price range and a few options with their own price and link.

### `list_marketplaces`

List all enabled marketplaces and their status.

### `search` / `fetch` (deep research)

Convenience pair following the [ChatGPT Deep Research tool contract](https://developers.openai.com/api/docs/guides/deep-research) — exact names, a single string argument each:

- `search(query)` — searches every enabled marketplace at once and returns `{ results: [{ id, title, text, url }] }`, where `id` is `marketplace:listingId`
- `fetch(id)` — returns full listing details for a `search` result ID as `{ id, title, text, url, metadata }`

Useful for research-style clients that expect these standard tool names; for filtered searches use `search_marketplace`.

## How It Works

**Facebook Marketplace** — Searches listings by location, radius, price, and query. Resolves city names to coordinates. No login or browser needed. Facebook serves non-browser callers a gated version of its search API from time to time (a single result with more pages behind it, or stubs with no listing inside); when that happens the server reads the logged-out search page instead, which still carries a full first page of results.

**eBay** — Uses the official eBay Browse API with OAuth 2.0 client credentials. Tokens are cached and auto-refreshed. The target regional marketplace is controlled by `EBAY_MARKETPLACE_ID` (default: `EBAY_US`).

**Depop** — Uses a headless browser to search listings, with price bounds and price sorts applied to the results. The browser instance is shared across requests.

**Poshmark** — Reads the JSON behind Poshmark's web app, so no browser is needed. Supports condition, brand, category, size, color, sort and price; a department is added to the search words. Poshmark is not location-based — all items ship nationally.

**SidelineSwap** — Reads the JSON behind SidelineSwap's storefront, so no browser is needed. Supports price, new/used condition, numeric category IDs, sort and offset. Prices are USD asking prices before shipping and tax.

**Jawa** — Reads the JSON that jawa.gg's search and product pages embed, so no browser is needed. Supports price, condition, numeric category IDs, sort, sold listings and offset. Prices are USD; shipping and a delivered total are shown when the seller set a flat rate for the contiguous US.

**OfferUp** — Reads the JSON embedded in OfferUp's search page. Supports price, radius, new condition and newest or price sort. OfferUp is local and works out the area from the network location of the machine running this server, so `location` has no effect.

**KSL Classifieds** — Reads the data KSL streams into its search and listing pages. Supports price, new condition and price sort, and leaves wanted ads out. Listing details include the description, every photo, condition and the seller's name.

**AbeBooks** — Reads the schema.org list in AbeBooks' search page, plus the condition grade and shipping price shown beside each result, so listings carry a delivered total. Supports price, new or used, price sort and offset.

**Shopify stores** — Uses the two Ajax API endpoints every Shopify storefront answers: predictive search and a single product. Listing ids name the store, as in `www.theproscloset.com/some-product-handle`. Price bounds are applied to the results, because predictive search has no price filter.

**Play It Again Sports** — Reads the product data embedded in the storefront's search and product pages, so no browser is needed. Supports price, new/used condition, sort and offset. Prices are in the store's currency (USD or CAD) before shipping and tax; price bounds only match US stores.

**Geartrade** — Reads Geartrade's Shopify storefront, so no browser is needed. Supports price, condition, brand, product type, size, price sort and offset. Prices are USD asking prices before shipping and tax.

## Development

```bash
git clone https://github.com/jlsookiki/secondhand-mcp.git
cd secondhand-mcp
npm install
npm run build
```

### Adding a Marketplace

1. Create a new file in `src/marketplaces/`
2. Extend `BaseMarketplace` and implement `search()` and optionally `getListingDetails()`
3. Add the constructor to `defaultMarketplaces` in `src/marketplaces/index.ts`, or to `optInMarketplaces` if it should only run when named in `MARKETPLACES`

## Limitations

- **Facebook**: May break if Facebook changes their frontend
- **eBay**: Requires developer API keys (free tier available)
- **Depop**: Requires Chrome/Chromium installed; slower than Facebook/eBay (~5s per search)
- **Poshmark**: Undocumented web app endpoint, so it may break if Poshmark changes it
- **SidelineSwap**: Undocumented storefront endpoints, so it may break if SidelineSwap changes them
- **OfferUp**: Reads data embedded in the search page, so it may break if the site changes; OfferUp chooses the area from the server's network location, only the first page of results is available, and there are no listing details
- **KSL Classifieds**: Reads data streamed into the page, so it may break if the site changes; only the first page of results (about a dozen) is available
- **AbeBooks**: Reads markup in the search page, so it may break if the site changes; AbeBooks throttles a client that searches often, and there are no listing details
- **Shopify stores**: Predictive search returns at most 10 products a store and does not report the store's currency
- **Jawa**: Reads data embedded in jawa.gg's pages, so it may break if the site changes them; searches at most five pages of 20 listings
- **Play It Again Sports**: Reads data embedded in the storefront's pages, so it may break if the site changes them; searches at most ten pages of 12 products
- **Geartrade**: Reads storefront pages, so it may break if Geartrade changes its theme
- **Rate limiting**: Don't make too many requests too quickly

## License

MIT
