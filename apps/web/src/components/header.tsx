"use client";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LightsButton } from "@/components/landing/house-lights";
import { Brand } from "@/components/landing/kit";
import * as sounds from "@/lib/sounds";
import UserMenu from "./user-menu";
import { WindowControls } from "./window-controls";

/**
 * The bar over the account pages: a strip of the stage with the brass rule
 * under it. In the desktop window it is also the title bar.
 */
export default function Header({
  lightsUp,
  onToggleLights,
}: {
  lightsUp: boolean;
  onToggleLights: () => void;
}) {
  const pathname = usePathname();
  const links: readonly { to: Route; label: string }[] = [
    { to: "/", label: "Home" },
    { to: "/dashboard", label: "Dashboard" },
  ];

  return (
    <header className="ap-bar bs-on-stage">
      {/* Window controls: pinned to the edge, never under content */}
      <WindowControls />

      {/* Content row: padded by CSS vars so it never overlaps the controls */}
      <div
        className="ap-bar-row"
        style={{
          paddingLeft: "max(16px, var(--titlebar-left, 0px))",
          paddingRight: "max(16px, var(--titlebar-right, 0px))",
        }}
      >
        <Brand />
        <nav aria-label="Account" className="ap-links">
          {links.map(({ to, label }) => (
            <Link
              aria-current={pathname === to ? "page" : undefined}
              className="ap-link"
              href={to}
              key={to}
            >
              {label}
            </Link>
          ))}
        </nav>

        {/* Empty area: this is the actual drag region */}
        <div className="ap-drag" data-tauri-drag-region />

        <LightsButton lightsUp={lightsUp} onToggle={onToggleLights} />
        <UserMenu />
      </div>
    </header>
  );
}
