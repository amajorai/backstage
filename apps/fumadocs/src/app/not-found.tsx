import type { Metadata } from "next";

import { DocsNotFound } from "@/components/docs-not-found";
import { DocsShell } from "@/components/docs-shell";
import { source } from "@/lib/source";

export const metadata: Metadata = { title: "Page not found" };

// Any other address the docs host does not have. It wears the docs layout
// too, so the reader lands among the docs and not on a bare error page.
export default function NotFound() {
  return (
    <DocsShell tree={source.getPageTree()}>
      <DocsNotFound />
    </DocsShell>
  );
}
