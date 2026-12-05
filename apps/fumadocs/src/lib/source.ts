import { type InferPageType, loader } from "fumadocs-core/source";
import { lucideIconsPlugin } from "fumadocs-core/source/lucide-icons";
import { metaSchema, pageSchema } from "fumadocs-core/source/schema";
import { defineDocs } from "fumadocs-mdx/macro";

import { docsContentRoute, docsImageRoute, docsRoute, siteUrl } from "./shared";

// MDX plugins (Mermaid, file trees) are global: see source.config.ts.
const docs = defineDocs({
  dir: "content/docs",
  docs: {
    // The date of the last Git commit that touched each page. A page with no
    // Git history yet (a new file, or a build without .git) has none.
    lastModified: true,
    postprocess: {
      includeProcessedMarkdown: true,
    },
    schema: pageSchema,
  },
  meta: {
    schema: metaSchema,
  },
});

// See https://fumadocs.dev/docs/headless/source-api for more info.
export const source = loader(docs.toFumadocsSource(), {
  baseUrl: docsRoute,
  plugins: [lucideIconsPlugin()],
});

export type DocsPage = InferPageType<typeof source>;

/** Joins a route and page segments into a root-relative URL. */
function routeUrl(page: DocsPage, route: string, segments: string[]): string {
  return `/${[page.locale, ...route.split("/"), ...segments].filter(Boolean).join("/")}`;
}

/** The page's share card, drawn by app/og/docs. */
export function getPageImageUrl(page: DocsPage) {
  const segments = [...page.slugs, "image.png"];
  return { segments, url: routeUrl(page, docsImageRoute, segments) };
}

/** The page as plain Markdown, served by app/llms.mdx/docs. */
export function getPageMarkdownUrl(page: DocsPage) {
  const segments = [...page.slugs, "content.md"];
  return { segments, url: routeUrl(page, docsContentRoute, segments) };
}

/** Absolute URL of a docs page. */
export function getPageAbsoluteUrl(page: DocsPage): string {
  return `${siteUrl}${page.url}`;
}

/** One page as Markdown with a short header, for the llms files. */
export async function getLLMText(page: DocsPage): Promise<string> {
  const processed = await page.data.getText("processed");
  const header = [
    `Source: ${getPageAbsoluteUrl(page)}`,
    page.data.description ? `Description: ${page.data.description}` : "",
    page.data.lastModified
      ? `Last updated: ${page.data.lastModified.toISOString().slice(0, 10)}`
      : "",
  ].filter(Boolean);

  return `# ${page.data.title}

${header.join("\n")}

${processed}`;
}
