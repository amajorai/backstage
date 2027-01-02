"use client";

import type * as PageTree from "fumadocs-core/page-tree";
import { useSidebar } from "fumadocs-ui/components/sidebar/base";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { PanelLeft } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect } from "react";

import { PhoneDrawers } from "@/components/phone-drawers";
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
      <PhoneDrawers />
      {children}
    </DocsLayout>
  );
}

function NoTitle() {
  return null;
}

// Whether the reader hid the sidebar, kept across pages, visits and Back.
const SIDEBAR_KEY = "bs-docs-sidebar";

// Runs before paint in the browser, and quietly does nothing on the server.
const useBrowserLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

function readHidden(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === "hidden";
  } catch {
    return false;
  }
}

/**
 * Hides and shows the sidebar on wide screens, and remembers the choice. On a
 * phone the sidebar is a drawer with its own close button, so this renders
 * nothing there.
 */
function SidebarToggle() {
  const { collapsed, mode, setCollapsed } = useSidebar();

  useBrowserLayoutEffect(() => {
    if (mode !== "full") {
      return;
    }
    const read = () => setCollapsed(readHidden());
    read();
    // A page the browser brings back from its memory on Back or Forward shows
    // the sidebar as it was left; read the choice again, as for another tab.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        read();
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === SIDEBAR_KEY || event.key === null) {
        read();
      }
    };
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("storage", onStorage);
    };
  }, [mode, setCollapsed]);

  if (mode !== "full") {
    return null;
  }
  const label = collapsed ? "Keep the sidebar open" : "Hide the sidebar";
  return (
    <button
      aria-label={label}
      className="bs-side-toggle"
      data-collapsed={collapsed}
      onClick={() => {
        const hide = !collapsed;
        setCollapsed(hide);
        try {
          window.localStorage.setItem(SIDEBAR_KEY, hide ? "hidden" : "shown");
        } catch {
          // Not saved; the sidebar still moves on this page.
        }
      }}
      title={label}
      type="button"
    >
      <PanelLeft aria-hidden="true" size={18} />
    </button>
  );
}
