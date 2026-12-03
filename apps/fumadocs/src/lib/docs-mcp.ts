import { McpServer } from "@modelcontextprotocol/server";
import { createFromSource } from "fumadocs-core/search/server";
import { z } from "zod";
import { siteUrl } from "@/lib/site";
import { getLLMText, source } from "@/lib/source";

/**
 * The docs MCP server: a read-only Model Context Protocol server over this
 * site (search, the page index and any page as Markdown), served at `/mcp`
 * for any MCP client. It never calls a Backstage API, and it reads the same
 * `source` and `getLLMText` as the `/llms*.txt` routes, so the two cannot
 * drift.
 */

const search = createFromSource(source, { language: "english" });

const MARK_TAGS = /<\/?mark>/g;
const LEADING_SLASHES = /^\/+/;

function stripHighlights(text: string): string {
  return text.replace(MARK_TAGS, "");
}

/**
 * Accept a full URL, a `/docs/...` path or bare slugs (`guides/setup`), and
 * return the page, or `undefined`.
 */
function resolvePage(input: string) {
  let path = input.trim();
  if (siteUrl && path.startsWith(siteUrl)) {
    path = path.slice(siteUrl.length);
  }
  path = path.split("#")[0]?.split("?")[0] ?? "";
  if (path.endsWith(".md")) {
    path = path.slice(0, -".md".length);
  }
  const slugs = path.replace(LEADING_SLASHES, "").split("/").filter(Boolean);
  if (slugs[0] === "docs") {
    slugs.shift();
  }
  return source.getPage(slugs);
}

function text(value: string, isError = false) {
  return {
    content: [{ type: "text" as const, text: value }],
    ...(isError ? { isError: true } : {}),
  };
}

/** A fresh docs MCP server for one HTTP exchange. */
export function createDocsServer(): McpServer {
  const server = new McpServer({ name: "backstage-docs", version: "1.0.0" });

  server.registerTool(
    "docs_search",
    {
      description: "Search the Backstage documentation.",
      inputSchema: z.object({
        query: z.string().describe("The search query."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe("Maximum number of results (default 8)."),
      }),
    },
    async ({ query, limit }) => {
      const results = (await search.search(query)).slice(0, limit ?? 8);
      if (results.length === 0) {
        return text(`No results for '${query}'.`);
      }
      const lines = results.map((result) => {
        const crumbs = (result.breadcrumbs ?? []).map(stripHighlights);
        const trail = crumbs.length > 0 ? `${crumbs.join(" / ")}: ` : "";
        return `- ${trail}${stripHighlights(result.content)} (${siteUrl}${result.url})`;
      });
      return text(
        `Docs search results for '${query}':\n${lines.join("\n")}\n\nUse docs_get_page with a result's URL to read the full page.`
      );
    }
  );

  server.registerTool(
    "docs_get_page",
    {
      description: "Read a Backstage documentation page as Markdown.",
      inputSchema: z.object({
        path: z
          .string()
          .describe(
            "The page to read: a URL, a /docs/... path or slugs such as 'test'."
          ),
      }),
    },
    async ({ path }) => {
      const page = resolvePage(path);
      if (!page) {
        return text(`Page not found: ${path}`, true);
      }
      return text(await getLLMText(page));
    }
  );

  server.registerTool(
    "docs_index",
    {
      description: "List every page of the Backstage documentation.",
      inputSchema: z.object({}),
    },
    () => {
      const pages = source
        .getPages()
        .sort((a, b) => a.url.localeCompare(b.url))
        .map(
          (page) =>
            `- ${page.data.title}: ${siteUrl}${page.url}${
              page.data.description ? ` (${page.data.description})` : ""
            }`
        );
      return text(
        `All Backstage documentation pages (${pages.length}):\n${pages.join("\n")}`
      );
    }
  );

  return server;
}
