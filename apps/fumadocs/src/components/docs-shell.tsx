"use client";

import type * as PageTree from "fumadocs-core/page-tree";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import type { ReactNode } from "react";

import { SiteHeader } from "@/components/site-header";
import { docsRoute } from "@/lib/shared";

/**
 * The docs layout under the website's header. The header carries the name,
 * the light switch and GitHub, so the sidebar drops its own copies and keeps
 * the search and the page tree.
 */
export function DocsShell({
  children,
  tree,
}: {
  children: ReactNode;
  tree: PageTree.Root;
}) {
  return (
    <DocsLayout
      nav={{ url: docsRoute }}
      slots={{ header: SiteHeader, navTitle: NoTitle }}
      themeSwitch={{ enabled: false }}
      tree={tree}
    >
      {children}
    </DocsLayout>
  );
}

function NoTitle() {
  return null;
}
