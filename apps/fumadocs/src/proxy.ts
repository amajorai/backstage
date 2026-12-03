import { isMarkdownPreferred, rewritePath } from "fumadocs-core/negotiation";
import { type NextRequest, NextResponse } from "next/server";

// `/docs/<page>.md`, and `/docs/<page>` asked for with `Accept: text/markdown`,
// serve the page's Markdown copy from `/llms.mdx/docs/<page>/content.md`.
const { rewrite: rewriteDocs } = rewritePath(
  "/docs{/*path}",
  "/llms.mdx/docs{/*path}/content.md"
);
const { rewrite: rewriteSuffix } = rewritePath(
  "/docs{/*path}.md",
  "/llms.mdx/docs{/*path}/content.md"
);

export default function proxy(request: NextRequest) {
  const suffix = rewriteSuffix(request.nextUrl.pathname);
  if (suffix) {
    return NextResponse.rewrite(new URL(suffix, request.nextUrl));
  }

  if (isMarkdownPreferred(request)) {
    const markdown = rewriteDocs(request.nextUrl.pathname);
    if (markdown) {
      return NextResponse.rewrite(new URL(markdown, request.nextUrl), {
        // This URL has two representations, selected by `Accept`.
        headers: { Vary: "Accept" },
      });
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/docs", "/docs.md", "/docs/:path*"],
};
