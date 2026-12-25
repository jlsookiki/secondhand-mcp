# Instructions for coding agents

An MCP server, published to npm, that searches secondhand marketplaces. It runs on the user's own machine over stdio.

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before you start. It covers what's in scope and what a new marketplace needs. If the task is out of scope, tell the user before writing code.

## Commands

```bash
npm install
npm run build                            # type-checks src
npm test                                 # full suite, no network
npx vitest run test/geartrade.test.ts    # one file
```

Build and tests must both pass before you finish.

## Layout

- `src/marketplaces/`: one folder or file per marketplace, registered in `index.ts`. For a new one, copy `sidelineswap/`.
- `src/tools/`: one handler per MCP tool. `definitions.ts` holds the descriptions the assistant reads, and `format.ts` the text it gets back.
- `src/types.ts`: the types shared by every marketplace.
- `test/`: Vitest tests, with saved responses in `test/fixtures/`.

## Code

- This is an ES module project, so relative imports end in `.js`.
- Prefer small named functions and constants. Comment only what the code can't show, such as a quirk of a site's response.
- Treat every field in a site's response as optional. Skip a row you can't read, but return an error if the site sent rows and none could be read.
- Write logs to stderr with `console.error`. Stdout carries the MCP protocol, so `console.log` breaks the server.
- When behavior changes, update its test and the docs in the same change. `CONTRIBUTING.md` lists every place a marketplace is described.

## Working on a change

- Change only what was asked. Leave unrelated refactors, formatting and version bumps out.
- For a bug fix, write a test that fails without the fix.
- Tests use saved responses, so passing them doesn't show that a live search works. [`CONTRIBUTING.md`](CONTRIBUTING.md#trying-it-in-your-app) shows how to run one. Say which live searches you ran and what came back. If you didn't run any, say that.
- Don't open a pull request or reply to review comments unless the user has read the change and asked you to.
