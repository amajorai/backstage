import type { Metadata } from "next";

import { DocsNotFound } from "@/components/docs-not-found";

export const metadata: Metadata = { title: "Page not found" };

// A docs address with no page. The docs layout wraps it.
export default function NotFound() {
  return <DocsNotFound />;
}
