"use client";

import type * as React from "react";
import { Drawer as DrawerPrimitive } from "vaul";

import { cn } from "@/lib/utils";

function Drawer({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Root>) {
  return <DrawerPrimitive.Root data-slot="drawer" {...props} />;
}

function DrawerTrigger({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Trigger>) {
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />;
}

function DrawerPortal({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Portal>) {
  return <DrawerPrimitive.Portal data-slot="drawer-portal" {...props} />;
}

function DrawerClose({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Close>) {
  return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />;
}

function DrawerOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Overlay>) {
  return (
    <DrawerPrimitive.Overlay
      className={cn(
        "data-open:fade-in-0 data-closed:fade-out-0 fixed inset-0 z-50 bg-black/30 data-closed:animate-out data-open:animate-in supports-backdrop-filter:backdrop-blur-sm",
        className
      )}
      data-slot="drawer-overlay"
      {...props}
    />
  );
}

// Every drawer floats as a card: a gap from the window edges it slides in
// from (8px on phones, 12px from the sm breakpoint up), plus the home
// indicator's safe area at the bottom, with all four corners rounded. Side
// drawers start below the desktop titlebar. `--initial-transform` is how far
// Vaul moves a drawer to hide it, so it clears the gap as well. Vaul's own
// ::after strip, which fills the screen edge under an edge-to-edge drawer,
// would show in the gap, so it is hidden.
const DRAWER_CARD =
  "after:hidden [--drawer-gap:0.5rem] sm:[--drawer-gap:0.75rem] [--drawer-bottom:calc(var(--drawer-gap)_+_env(safe-area-inset-bottom))] [--drawer-top:calc(var(--titlebar-height,0px)_+_var(--drawer-gap))]";

// A drawer is never taller than half the screen on a phone or a narrow
// window (below md, where dialogs turn into drawers too). A bottom or top
// drawer grows with its content up to half the screen. A side drawer is half
// the screen tall and sits at the bottom of its edge, where the thumb is; from
// md up it runs the full height again. The handle, header and footer keep
// their size and stay put, the part between them scrolls (CredenzaBody, or a
// drawer's own `min-h-0 overflow-y-auto` body), and a scroll that reaches the
// end of a list stops there instead of moving the page behind.
const DRAWER_HALF =
  "overscroll-contain **:overscroll-contain data-[vaul-drawer-direction=bottom]:max-h-[50dvh] data-[vaul-drawer-direction=top]:max-h-[50dvh] max-md:data-[vaul-drawer-direction=left]:h-[50dvh] max-md:data-[vaul-drawer-direction=right]:h-[50dvh]";

const DRAWER_SIDES =
  "data-[vaul-drawer-direction=bottom]:inset-x-(--drawer-gap) data-[vaul-drawer-direction=bottom]:bottom-(--drawer-bottom) data-[vaul-drawer-direction=bottom]:[--initial-transform:calc(100%_+_var(--drawer-bottom))] data-[vaul-drawer-direction=top]:inset-x-(--drawer-gap) data-[vaul-drawer-direction=top]:top-(--drawer-top) data-[vaul-drawer-direction=top]:[--initial-transform:calc(100%_+_var(--drawer-top))] md:data-[vaul-drawer-direction=left]:top-(--drawer-top) data-[vaul-drawer-direction=left]:bottom-(--drawer-bottom) data-[vaul-drawer-direction=left]:left-(--drawer-gap) data-[vaul-drawer-direction=left]:[--initial-transform:calc(100%_+_var(--drawer-gap))] md:data-[vaul-drawer-direction=right]:top-(--drawer-top) data-[vaul-drawer-direction=right]:bottom-(--drawer-bottom) data-[vaul-drawer-direction=right]:right-(--drawer-gap) data-[vaul-drawer-direction=right]:[--initial-transform:calc(100%_+_var(--drawer-gap))]";

function DrawerContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Content>) {
  return (
    <DrawerPortal data-slot="drawer-portal">
      <DrawerOverlay />
      <DrawerPrimitive.Content
        className={cn(
          "group/drawer-content fixed z-50 flex h-auto flex-col overflow-hidden rounded-4xl border border-border bg-popover bg-clip-padding p-2 text-sm shadow-xl data-[vaul-drawer-direction=left]:w-3/4 data-[vaul-drawer-direction=right]:w-3/4 data-[vaul-drawer-direction=left]:sm:max-w-sm data-[vaul-drawer-direction=right]:sm:max-w-sm",
          DRAWER_CARD,
          DRAWER_HALF,
          DRAWER_SIDES,
          className
        )}
        data-slot="drawer-content"
        {...props}
      >
        <div className="mx-auto mt-4 hidden h-1.5 w-[100px] shrink-0 rounded-full bg-muted group-data-[vaul-drawer-direction=bottom]/drawer-content:block" />
        {children}
      </DrawerPrimitive.Content>
    </DrawerPortal>
  );
}

function DrawerHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col gap-0.5 p-4 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-center group-data-[vaul-drawer-direction=top]/drawer-content:text-center md:gap-1.5 md:text-left",
        className
      )}
      data-slot="drawer-header"
      {...props}
    />
  );
}

function DrawerFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("mt-auto flex shrink-0 flex-col gap-2 p-4", className)}
      data-slot="drawer-footer"
      {...props}
    />
  );
}

function DrawerTitle({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Title>) {
  return (
    <DrawerPrimitive.Title
      className={cn(
        "font-heading font-medium text-base text-foreground",
        className
      )}
      data-slot="drawer-title"
      {...props}
    />
  );
}

function DrawerDescription({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Description>) {
  return (
    <DrawerPrimitive.Description
      className={cn("text-muted-foreground text-sm", className)}
      data-slot="drawer-description"
      {...props}
    />
  );
}

export {
  Drawer,
  DrawerPortal,
  DrawerOverlay,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
};
