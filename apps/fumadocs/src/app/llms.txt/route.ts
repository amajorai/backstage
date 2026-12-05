import { llms } from "fumadocs-core/source";

import { siteUrl } from "@/lib/shared";
import { source } from "@/lib/source";

export const revalidate = false;

export function GET() {
  const body = `${llms(source).index()}

## Machine-readable versions

- [Every page in one Markdown file](${siteUrl}/llms-full.txt)
- Any docs page as Markdown: add \`.md\` to its URL (for example ${siteUrl}/docs/get-started/install.md), or send \`Accept: text/markdown\`
- [Sitemap](${siteUrl}/sitemap.xml)
`;

  return new Response(body, {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}
