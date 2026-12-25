# Secondhand MCP

[![npm](https://img.shields.io/npm/v/secondhand-mcp)](https://www.npmjs.com/package/secondhand-mcp)
[![CI](https://github.com/jlsookiki/secondhand-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/jlsookiki/secondhand-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/secondhand-mcp)](LICENSE)

Search Facebook Marketplace, eBay, Depop, Poshmark and more from Claude, Cursor, or any other app that runs local MCP servers.

Ask for things the way you'd ask a friend:

- "Find a Herman Miller Aeron near Austin, TX for under $400."
- "What are people asking for a used Nintendo Switch OLED on eBay?"
- "Look for vintage Levi's jackets in a medium on Poshmark."
- "Show me the photos and full description for the second one."

It only searches. It can't message sellers, make offers or buy anything.

> [!TIP]
> **Want it in ChatGPT, or on your phone?** This version runs on your computer, so it only works in apps on that computer. [Secondhand MCP Cloud](https://secondhandmcp.com) works in ChatGPT, Claude and other assistants with nothing to install. It has a free tier and doesn't ask for a card.

## Install

You need [Node.js](https://nodejs.org) 22 or later.

### Claude Desktop

Open **Settings > Developer > Edit Config** and add:

```json
{
  "mcpServers": {
    "secondhand": {
      "command": "npx",
      "args": ["-y", "secondhand-mcp"]
    }
  }
}
```

Restart Claude Desktop, then ask it to find something. Cursor and most other apps take the same config.

### Claude Code

```bash
claude mcp add --scope user secondhand -- npx -y secondhand-mcp
```

Facebook Marketplace and Poshmark work right away. Depop works if you have Chrome, and eBay needs [free API keys](#add-ebay).

## Marketplaces

| Marketplace | Name | What it needs | Good to know |
|---|---|---|---|
| Facebook Marketplace | `facebook` | A location | Searches around one city, 25 miles out unless you say otherwise |
| eBay | `ebay` | [Free API keys](#add-ebay) | Searches one country's site at a time, the US by default |
| Depop | `depop` | Chrome or Chromium | Opens Chrome in the background, so a search takes about 5 seconds |
| Poshmark | `poshmark` | Nothing | Filters by brand, size and color |
| SidelineSwap | `sidelineswap` | Off until you [turn it on](#choose-marketplaces) | Used sports gear, priced in USD. Reads up to 500 results at a time, plus up to 500 sold ones if you ask for them |
| Play It Again Sports | `playitagain` | Off until you [turn it on](#choose-marketplaces) | New and used gear from US and Canadian stores. Checks the first 120 products, and price filters only match US stores |
| Geartrade | `geartrade` | Off until you [turn it on](#choose-marketplaces) | Used outdoor and ski gear, priced in USD. Reads the first 3 pages of results |

Apart from eBay's, these searches rely on each site's own pages, so one can stop working when a site changes. If that happens, please [open an issue](https://github.com/jlsookiki/secondhand-mcp/issues). Searching too often in a short time can also get you rate limited.

## Settings

Settings go in an `env` block next to `args` in your config.

### Add eBay

1. Create a free account at [developer.ebay.com](https://developer.ebay.com).
2. Create an application to get a Client ID and Client Secret.
3. Add both to your config:

```json
"env": {
  "EBAY_CLIENT_ID": "your-client-id",
  "EBAY_CLIENT_SECRET": "your-client-secret"
}
```

To search another country's eBay, also set `EBAY_MARKETPLACE_ID`.

<details>
<summary>eBay country values</summary>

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

See the [eBay docs](https://developer.ebay.com/api-docs/static/rest-request-components.html#marketpl) for the full list.

</details>

<details>
<summary>Sharing a Claude Code config without your keys in it</summary>

Put this in [`.mcp.json` in your project root](https://code.claude.com/docs/en/mcp#project-scope), and set `EBAY_CLIENT_ID` and `EBAY_CLIENT_SECRET` in your environment before you start Claude Code:

```json
{
  "mcpServers": {
    "secondhand": {
      "command": "npx",
      "args": ["-y", "secondhand-mcp"],
      "env": {
        "EBAY_CLIENT_ID": "${EBAY_CLIENT_ID:-}",
        "EBAY_CLIENT_SECRET": "${EBAY_CLIENT_SECRET:-}",
        "EBAY_MARKETPLACE_ID": "${EBAY_MARKETPLACE_ID:-EBAY_US}"
      }
    }
  }
}
```

</details>

### Choose marketplaces

Facebook, eBay, Depop and Poshmark are on by default. To pick your own, list the names from the table above:

```json
"env": {
  "MARKETPLACES": "facebook,ebay,sidelineswap"
}
```

Only the ones you list will run.

### Depop on a Mac

The first Depop search may ask whether Node.js can control Chrome. Allow it once and it won't ask again.

## Tools

Your assistant picks these for you, so you only need this section if you're building on top of the server.

<details>
<summary><code>search_marketplace</code>: search one marketplace, or all of them</summary>

| Parameter | Required | Default | Description |
|-----------|----------|---------|-------------|
| `query` | Yes | | Search terms |
| `marketplace` | No | `facebook` | `facebook`, `ebay`, `depop`, `poshmark`, `sidelineswap`, `playitagain`, `geartrade`, or `all` |
| `location` | For Facebook | | City to search in, as `City, ST` or `City, Country` (Facebook only) |
| `radiusMiles` | No | `25` | Search radius in miles, up to 500 (Facebook only) |
| `maxPrice` | No | | Maximum price (Play It Again Sports: US stores only) |
| `minPrice` | No | | Minimum price (Play It Again Sports: US stores only) |
| `limit` | No | `20` | Max results |
| `offset` | No | `0` | Starting result offset for eBay, SidelineSwap, Play It Again Sports, and Geartrade; other marketplaces ignore it |
| `showSold` | No | `false` | Include sold items (Facebook, SidelineSwap) |
| `includeImages` | No | `false` | Include image URLs in output |
| `sort` | No | `relevance` | Sort order (Poshmark, SidelineSwap, Play It Again Sports; Facebook: newest and price, within its best matches; Depop: price sorts only; Geartrade: relevance and price only): `relevance`, `newest`, `most_popular`, `price_low_to_high`, `price_high_to_low` |
| `condition` | No | | Item condition. eBay: `new` or `used` only; a finer grade counts as used. Poshmark: `new` (with tags), `like_new`, `good`, `fair`. SidelineSwap: `new` or `used` only; a finer grade counts as used. Play It Again Sports: `new` or `used` only; a finer grade counts as used. Geartrade: `new`, `excellent`, `good`, `fair`, `used` |
| `category` | No | | Product category. SidelineSwap: numeric ID, e.g. `110030` (goalie masks). Geartrade: exact product type, e.g. `Alpine Skis w/ Bindings`. Poshmark: `Jackets_&_Coats`, `Dresses`, `Shoes`, `Accessories`, etc. |
| `brand` | No | | Brand filter (Poshmark, Geartrade): e.g. `"Nike"`, `"Levi's"`, `"Gucci"` |
| `department` | No | | Department (Poshmark only, added to the search words): `Women`, `Men`, `Kids` |
| `sizes` | No | | Size filter (Poshmark, Geartrade): e.g. `["S", "M", "L"]` or `["US 9", "US 10"]` |
| `colors` | No | | Color filter (Poshmark only): `black`, `white`, `red`, `blue`, `green`, `yellow`, `orange`, `pink`, `purple`, `brown`, `grey`, `cream`, `multi`, `silver`, `gold` |

What comes back:

| Field | Facebook | eBay | Depop | Poshmark |
|-------|----------|------|-------|----------|
| Title | Yes | Yes | Yes | Yes |
| Price | Yes | Yes | Yes | Yes |
| Location | City | City, State | No | No |
| Photo count | 1 thumbnail | 1 thumbnail | 1 thumbnail | 1 thumbnail |
| Shipping cost | No | Cheapest, with delivered total | No | No |

</details>

<details>
<summary><code>get_listing_details</code>: one listing in full</summary>

Get full details for a specific listing using an ID from search results.

| Parameter | Required | Default | Description |
|-----------|----------|---------|-------------|
| `listingId` | Yes | | Listing ID from search results; for eBay also a listing link or a Share link (`ebay.us`, `ebay.io`) |
| `marketplace` | No | `facebook` | `facebook`, `ebay`, `depop`, `poshmark`, `sidelineswap`, `playitagain`, or `geartrade`; not needed for an eBay link or an id like `ebay:123` |
| `options` | No | | eBay only: the options wanted from a listing sold in several, e.g. `{"Size": ["L"]}` |

What comes back:

| Field | Facebook | eBay | Depop | Poshmark |
|-------|----------|------|-------|----------|
| Title and price | Yes, with the price before a drop | No | No | No |
| Condition | Yes | No | No | No |
| Date listed | Yes | No | No | No |
| Sold or pending | Yes | No | No | No |
| Description | Yes | Yes | Yes | Yes |
| All photos | Yes | Yes | Yes | Yes |
| Location | City | City, State, Country | No | No |
| Seller | Name | Username | Username | Username |
| Brand | No | No | Yes | No |
| Delivery types | Yes | Yes | No | No |
| Shipping | Yes/No | Cost per service | Always listed as available | Always listed as available |

An eBay listing sold in several options (sizes, colours) also shows what the options differ by, every value they come in, the price range and a few options with their own price and link.

</details>

<details>
<summary><code>list_marketplaces</code>, <code>search</code> and <code>fetch</code></summary>

`list_marketplaces` shows which marketplaces are on and whether each one needs API keys.

`search` and `fetch` follow the [ChatGPT deep research format](https://developers.openai.com/api/docs/guides/deep-research), for apps that expect those names:

- `search(query, location?)` searches every marketplace that's on and returns `{ results: [{ id, title, text, url }] }`. Facebook is only included when you give a `location`.
- `fetch(id)` takes an `id` from `search` and returns `{ id, title, text, url, metadata }`.

</details>

## Contributing

Bug fixes and new marketplaces are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup and what a new marketplace needs.

## License

[MIT](LICENSE)
