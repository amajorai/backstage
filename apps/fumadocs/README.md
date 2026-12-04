# fumadocs

This is a Next.js application generated with
[Create Fumadocs](https://github.com/fuma-nama/fumadocs).

Run development server:

```bash
npm run dev
# or
pnpm dev
# or
yarn dev
```

Open http://localhost:3000 with your browser to see the result.

## Explore

In the project, you can see:

- `lib/source.ts`: Code for content source adapter, [`loader()`](https://fumadocs.dev/docs/headless/source-api) provides the interface to access your content.
- `lib/layout.shared.tsx`: Shared options for layouts, optional but preferred to keep.

| Route                     | Description                                            |
| ------------------------- | ------------------------------------------------------ |
| `app/(home)`              | The route group for your landing page and other pages. |
| `app/docs`                | The documentation layout and pages.                    |
| `app/api/search/route.ts` | The Route Handler for search.                          |

### For agents and readers

| Address | What it is |
| --- | --- |
| `/llms.txt` | Index of every page, in the [llms.txt](https://llmstxt.org) format. |
| `/llms-full.txt` | Every page as Markdown in one file. |
| `/docs/<page>.md` | One page as Markdown (also `/docs/<page>` with `Accept: text/markdown`). |
| `/mcp` | Read-only MCP server (stateless HTTP): `docs_search`, `docs_get_page`, `docs_index`. |
| `/og/docs/<page>/image.png` | Share image of a page. |
| `/.well-known/security.txt` | RFC 9116 security contact (A Major's security inbox); `/security.txt` redirects there. |

Every page has Copy Markdown and Open (ChatGPT, Claude, GitHub, Markdown)
buttons, a "last updated" date, and JSON-LD. The date is the page's last
commit: from git in a full clone, from the committed `content-timestamps.json`
in the Docker image (no `.git`). The pre-commit hook rewrites that file when a
docs page is staged; `bun run timestamps:check` fails when it is stale and
`bun run timestamps` rewrites it. Fenced ```mermaid blocks
draw as charts, and paragraphs and list items carry a stable id with
`data-block="feedback"`. Set `NEXT_PUBLIC_DOCS_URL` at build time for absolute
links in the Markdown copies, JSON-LD and MCP results.

### Fumadocs MDX

A `source.config.ts` config file has been included, you can customise different options like frontmatter schema.

Read the [Introduction](https://fumadocs.dev/docs/mdx) for further details.

## Learn More

To learn more about Next.js and Fumadocs, take a look at the following
resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js
  features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.
- [Fumadocs](https://fumadocs.dev) - learn about Fumadocs
