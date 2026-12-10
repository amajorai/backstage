"use client";

import type * as PageTree from "fumadocs-core/page-tree";
import { useSidebar } from "fumadocs-ui/components/sidebar/base";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { PanelLeft } from "lucide-react";
import type { ReactNode } from "react";

import { SiteHeader } from "@/components/site-header";
import { docsRoute } from "@/lib/shared";

/**
 * The docs layout under the website's header. The header carries the name,
 * the light switch and GitHub, so the sidebar drops its own copies and keeps
 * the search and the page tree. The button that hides the sidebar sits at
 * the foot of the sidebar, not above the page tree.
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
      sidebar={{ collapsible: false, footer: <SidebarToggle /> }}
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

/**
 * Hides and shows the sidebar on wide screens. On a phone the sidebar is a
 * drawer with its own close button, so this renders nothing there.
 */
function SidebarToggle() {
  const { collapsed, mode, setCollapsed } = useSidebar();
  if (mode !== "full") {
    return null;
  }
  const label = collapsed ? "Keep the sidebar open" : "Hide the sidebar";
  return (
    <button
      aria-label={label}
      className="bs-side-toggle"
      data-collapsed={collapsed}
      onClick={() => setCollapsed((prev) => !prev)}
      title={label}
      type="button"
    >
      <PanelLeft aria-hidden="true" size={18} />
    </button>
  );
}
