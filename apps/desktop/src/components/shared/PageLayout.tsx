import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageLayoutProps {
  /** Contents of the bottom toolbar bar. */
  toolbar: ReactNode;
  /** Extra classes for the toolbar bar (for example rounded corners). */
  toolbarClassName?: string;
  /** The page body, straight on the app floor. */
  children: ReactNode;
}

/** A tab page: the body on the app floor, its toolbar island underneath. */
export function PageLayout({
  toolbar,
  toolbarClassName,
  children,
}: PageLayoutProps) {
  return (
    <>
      <div
        className="bs-stage"
        data-dialog-container="active"
      >
        {children}
      </div>
      <div className="px-3 pt-2 pb-3">
        <div
          className={cn(
            "bs-island bs-island-pill relative flex h-11 items-center justify-between px-4",
            toolbarClassName
          )}
        >
          {toolbar}
        </div>
      </div>
    </>
  );
}
