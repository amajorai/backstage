import { docs } from "fumadocs-mdx:collections/server";
import { type InferPageType, llms, loader } from "fumadocs-core/source";
import { lucideIconsPlugin } from "fumadocs-core/source/lucide-icons";

import { siteUrl } from "@/lib/site";

// See https://fumadocs.dev/docs/headless/source-api for more info
export const source = loader({
  baseUrl: "/docs",
  source: docs.toFumadocsSource(),
  plugins: [lucideIconsPlugin()],
});

export type DocsPage = InferPageType<typeof source>;

/** The `llms.txt` index of every page, from the page tree. */
export const docsLlms = llms(source);

export function getPageImage(page: DocsPage) {
  const segments = [...page.slugs, "image.png"];

  return {
    segments,
    url: `/og/docs/${segments.join("/")}`,
  };
}

/** The Markdown copy of a page, served at `/docs/<page>.md`. */
export function getPageMarkdownUrl(page: DocsPage) {
  const segments = [...page.slugs, "content.md"];

  return {
    segments,
    url: `/llms.mdx/docs/${segments.join("/")}`,
  };
}

/** One page as Markdown, with a short header agents can parse. */
export async function getLLMText(page: DocsPage) {
  const processed = await page.data.getText("processed");
  const header = [
    `Source: ${siteUrl}${page.url}`,
    `Title: ${page.data.title}`,
    `Description: ${page.data.description || "(no description)"}`,
  ].join("\n");

  return `${header}

# ${page.data.title}

${processed}`;
}
