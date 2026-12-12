"use client";

import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";
import { XIcon } from "lucide-react";
import type * as React from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

function Sheet({ ...props }: SheetPrimitive.Root.Props) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
  return (
    <SheetPrimitive.Backdrop
      className={cn(
        "fixed top-[var(--titlebar-height,0px)] right-0 bottom-0 left-0 z-50 bg-black/30 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 supports-backdrop-filter:backdrop-blur-sm",
        className
      )}
      data-slot="sheet-overlay"
      {...props}
    />
  );
}

// A sheet floats as a card, like the drawers: a gap from the window edges
// (8px on phones, 12px from the sm breakpoint up), plus the home indicator's
// safe area at the bottom, with all four corners rounded. Sheets start below
// the desktop titlebar, where their backdrop starts.
const SHEET_CARD =
  "[--sheet-gap:0.5rem] sm:[--sheet-gap:0.75rem] [--sheet-bottom:calc(var(--sheet-gap)_+_env(safe-area-inset-bottom))] [--sheet-top:calc(var(--titlebar-height,0px)_+_var(--sheet-gap))] data-[side=bottom]:inset-x-(--sheet-gap) data-[side=bottom]:bottom-(--sheet-bottom) data-[side=top]:inset-x-(--sheet-gap) data-[side=top]:top-(--sheet-top) md:data-[side=left]:top-(--sheet-top) data-[side=left]:bottom-(--sheet-bottom) data-[side=left]:left-(--sheet-gap) md:data-[side=right]:top-(--sheet-top) data-[side=right]:bottom-(--sheet-bottom) data-[side=right]:right-(--sheet-gap)";

// Never taller than half the screen on a phone or a narrow window (below
// md), like the drawers: a bottom or top sheet grows with its content up to
// half the screen, a side sheet is half the screen tall at the bottom of its
// edge and runs the full height again from md up. Header and footer keep
// their size; a scroll that reaches the end of a list stops in the sheet.
const SHEET_HALF =
  "overscroll-contain **:overscroll-contain data-[side=bottom]:max-h-[50dvh] data-[side=top]:max-h-[50dvh] max-md:data-[side=left]:h-[50dvh] max-md:data-[side=right]:h-[50dvh]";

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  ...props
}: SheetPrimitive.Popup.Props & {
  side?: "top" | "right" | "bottom" | "left";
  showCloseButton?: boolean;
}) {
  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetPrimitive.Popup
        className={cn(
          "fixed z-50 flex flex-col overflow-hidden rounded-4xl border bg-popover bg-clip-padding text-popover-foreground text-sm shadow-xl transition duration-200 ease-in-out data-[side=left]:data-ending-style:translate-x-[-2.5rem] data-[side=left]:data-starting-style:translate-x-[-2.5rem] data-[side=right]:data-ending-style:translate-x-[2.5rem] data-[side=right]:data-starting-style:translate-x-[2.5rem] data-[side=bottom]:data-ending-style:translate-y-[2.5rem] data-[side=bottom]:data-starting-style:translate-y-[2.5rem] data-[side=top]:data-ending-style:translate-y-[-2.5rem] data-[side=top]:data-starting-style:translate-y-[-2.5rem] data-[side=left]:w-3/4 data-[side=right]:w-3/4 data-ending-style:opacity-0 data-starting-style:opacity-0 data-[side=left]:sm:max-w-sm data-[side=right]:sm:max-w-sm",
          SHEET_CARD,
          SHEET_HALF,
          className
        )}
        data-side={side}
        data-slot="sheet-content"
        {...props}
      >
        {children}
        {showCloseButton && (
          <SheetPrimitive.Close
            data-slot="sheet-close"
            render={
              <Button
                className="absolute top-4 right-4 bg-secondary"
                size="icon-sm"
                variant="ghost"
              />
            }
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Popup>
    </SheetPortal>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("flex shrink-0 flex-col gap-1.5 p-6", className)}
      data-slot="sheet-header"
      {...props}
    />
  );
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("mt-auto flex shrink-0 flex-col gap-2 p-6", className)}
      data-slot="sheet-footer"
      {...props}
    />
  );
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return (
    <SheetPrimitive.Title
      className={cn(
        "font-heading font-medium text-base text-foreground",
        className
      )}
      data-slot="sheet-title"
      {...props}
    />
  );
}

function SheetDescription({
  className,
  ...props
}: SheetPrimitive.Description.Props) {
  return (
    <SheetPrimitive.Description
      className={cn("text-muted-foreground text-sm", className)}
      data-slot="sheet-description"
      {...props}
    />
  );
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
};
