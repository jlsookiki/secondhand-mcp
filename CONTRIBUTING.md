# Contributing

Bug fixes, docs fixes and new marketplaces are all welcome. You don't need to open an issue first.

```bash
npm install
npm run build
npm test
```

You need Node 22 or later. CI runs the same build and tests on every pull request.

### Trying it in your app

Build it, then point your MCP client at the built server:

```json
{
  "mcpServers": {
    "secondhand-dev": {
      "command": "node",
      "args": ["/path/to/secondhand-mcp/dist/index.js"],
      "env": {
        "MARKETPLACES": "sidelineswap"
      }
    }
  }
}
```

Set `MARKETPLACES` to the one you're working on. After each change, build again and restart the client.

## Scope

Some things won't be merged, however well they're built:

- **Anything that acts for the user.** Every tool is read-only. Nothing buys, messages a seller or makes an offer.
- **Signing in to a marketplace** with someone's account or cookies. Official API keys, like eBay's, are fine.
- **Telemetry**, or sending searches anywhere except the marketplace being searched.
- **Transports other than stdio.**

Please ask in an issue before adding a dependency. Most marketplaces only need `fetch`.

## Adding a marketplace

Send one marketplace per pull request.

Copy the layout of [`src/marketplaces/sidelineswap/`](src/marketplaces/sidelineswap/): `index.ts` makes the requests, `query.ts` builds them, `parse.ts` turns responses into listings and `wire.ts` holds the response types. Extend `BaseMarketplace`, then add yours to `optInMarketplaces` in [`src/marketplaces/index.ts`](src/marketplaces/index.ts). Opt-in marketplaces run only when someone names them in `MARKETPLACES`, so they don't slow down everyone else's searches.

### What it needs

- **Search.** Every result has a stable id, a title, a working link, and a price in the right currency (or "Price not listed"). Include photos and condition when the site shows them.
- **Listing details.** `getListingDetails()` takes an id from search or a listing link, and returns the description and every photo. The `fetch` tool needs it too.
- **Filters.** Minimum price, maximum price and new or used all work, either through the site or by filtering the results. If the site only knows new and used, count a finer condition such as `good` as used. Ignore filters the site can't support. Don't return an error for them.
- **Location.** If the site is for local pickup, it searches the `location` the user gives. Sites that ship can ignore it.
- **Paging.** It respects `limit` and `offset`, and reads past the first page when the site has more. If the site or your own page limit cuts the results short, say so in the result's `note`.
- **Order.** With no `sort` given, results stay in the site's own order.
- **Failures.** Requests time out. An error names the marketplace and the reason. If a later page fails, return the listings already found with a `note`. Never return an empty result when the search actually failed. That includes a page of results where none could be read.
- **Tests.** Saved sample responses in `test/fixtures/` cover search, details, an unexpected response, and a page where no result can be read. Add the name to the opt-in test in `test/registry.test.ts`. Tests don't touch the network. Remove personal details from the samples.
- **Docs.** Say which filters work, and add the marketplace everywhere the others are listed:
  - the README: the marketplace table, the `MARKETPLACES` values, the tool parameter tables, How It Works and Limitations
  - the tool descriptions in [`src/tools/definitions.ts`](src/tools/definitions.ts)
  - the `MARKETPLACES` description in [`server.json`](server.json)

Sorting, sold listings, category, brand, size, shipping cost and listing date are nice to have.

### What makes a good fit

The site should have mostly secondhand items, results that match the search, and enough of them to be useful. It should also keep working across repeated searches. A site that returns only a dozen results, or mostly new retail stock, probably isn't a fit.

## Using AI

AI tools are welcome. Whatever you use, you're responsible for the pull request:

- Understand the change well enough to explain it.
- Run it yourself against the live site, not only the tests.
- Read and stand behind every reply to a review comment.
- Say so in the pull request if AI wrote most of it.

If you use a coding agent, [`AGENTS.md`](AGENTS.md) has its instructions.

## After you open a pull request

- Leave "Allow edits by maintainers" on. Small fixes may be pushed to your branch to save you a round trip.
- Merged changes go out with the next npm release, which may not be right away.
- An opt-in marketplace that stops working and doesn't get fixed may be removed.
