import { notFound } from "next/navigation";

import {
  getLLMText,
  getPageAbsoluteUrl,
  getPageMarkdownUrl,
  source,
} from "@/lib/source";

export const revalidate = false;

export async function GET(
  _req: Request,
  { params }: RouteContext<"/llms.mdx/docs/[[...slug]]">
) {
  const { slug } = await params;
  // The last segment is "content.md".
  const page = source.getPage(slug?.slice(0, -1));
  if (!page) {
    notFound();
  }

  return new Response(await getLLMText(page), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      // Search engines credit the HTML page, not this Markdown copy.
      Link: `<${getPageAbsoluteUrl(page)}>; rel="canonical"`,
    },
  });
}

export function generateStaticParams() {
  return source.getPages().map((page) => ({
    lang: page.locale,
    slug: getPageMarkdownUrl(page).segments,
  }));
}
