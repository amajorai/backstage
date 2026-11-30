import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageLayoutProps {
  /** Contents of the bottom toolbar bar. */
  toolbar: ReactNode;
  /** Extra classes for the toolbar bar (for example rounded corners). */
  toolbarClassName?: string;
  /** The page body inside the bordered card. */
  children: ReactNode;
}

/** A tab page: the bordered content card with its toolbar bar underneath. */
export function PageLayout({
  toolbar,
  toolbarClassName,
  children,
}: PageLayoutProps) {
  return (
    <>
      <div
        className="relative mx-1 flex flex-1 flex-col overflow-hidden rounded-xl border-2 border-border bg-background"
        data-dialog-container="active"
      >
        {children}
      </div>
      <div className="mx-1 mb-1">
        <div
          className={cn(
            "relative flex h-12 items-center justify-between bg-muted px-4",
            toolbarClassName
          )}
        >
          {toolbar}
        </div>
      </div>
    </>
  );
}
