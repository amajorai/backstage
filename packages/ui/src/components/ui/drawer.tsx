"use client";

import type * as React from "react";
import {
  useContext,
  useEffect,
  useInsertionEffect,
  useRef,
  useState,
} from "react";
import { Drawer as DrawerPrimitive } from "vaul";

import { cn } from "@/lib/utils";
import {
  DialogContainerContext,
  DrawerPopupContext,
} from "../../lib/dialog-container";
import { attachDrawerTouch } from "../../lib/drawer-touch";

/**
 * A bottom drawer moves by `attachDrawerTouch`, which gives it two heights.
 * Vaul's own drag and its own keyboard handling are off there (without a
 * `Drawer.Handle`, `handleOnly` leaves nothing to drag by). The other sides
 * keep Vaul's drag.
 */
function Drawer({
  direction = "bottom",
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Root>) {
  const own =
    direction === "bottom" ? { handleOnly: true, repositionInputs: false } : {};
  return (
    <DrawerPrimitive.Root
      data-slot="drawer"
      direction={direction}
      {...own}
      {...props}
    />
  );
}

function DrawerTrigger({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Trigger>) {
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />;
}

/**
 * A drawer slides over the whole window, so it mounts in the window's
 * dialog host when there is one (the site frame, which carries the
 * theme and fonts, or an open Settings window), else on the body. Never in
 * a pane: a pane can be scrolled, clipped or transformed on a phone, and a
 * fixed drawer inside it would open off screen or not at all.
 */
function useDrawerContainer(container?: HTMLElement | null) {
  const containerRef = useContext(DialogContainerContext);
  if (container) {
    return container;
  }
  const fromContext = containerRef?.current;
  if (fromContext?.dataset.dialogContainer === "window") {
    return fromContext;
  }
  if (typeof document === "undefined") {
    return undefined;
  }
  const windows = document.querySelectorAll<HTMLElement>(
    "[data-dialog-container='window']"
  );
  return windows.item(windows.length - 1) ?? undefined;
}

function DrawerPortal({
  container,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Portal>) {
  const host = useDrawerContainer(container as HTMLElement | null | undefined);
  return (
    <DrawerPrimitive.Portal
      container={host}
      data-slot="drawer-portal"
      {...props}
    />
  );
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
// would show in the gap, so it is hidden. A phone keyboard lifts the card by
// `--drawer-keyboard` (lib/drawer-touch.ts).
const DRAWER_CARD =
  "after:hidden [--drawer-gap:0.5rem] sm:[--drawer-gap:0.75rem] [--drawer-bottom:calc(var(--drawer-gap)_+_max(env(safe-area-inset-bottom),var(--drawer-keyboard,0px)))] [--drawer-top:calc(var(--titlebar-height,0px)_+_var(--drawer-gap))]";

// Only a bottom drawer (the bottom sheet a dialog turns into on a phone or a
// narrow window) has two heights, `--drawer-max`: it opens with its content up
// to half the screen, and a pull or a tap on its handle makes it grow up to
// 2rem below the top, or to just below the app's titlebar. A drawer with a fixed height takes `h-(--drawer-max)`.
// A top drawer stops at 80vh. A left or right drawer is a side
// panel: it runs the full height of its edge at every width. In all of them
// the handle, header and footer keep their size and stay put, the part
// between them scrolls (CredenzaBody, or a drawer's own `min-h-0
// overflow-y-auto` body), and a scroll that reaches the end of a list stops
// there instead of moving the page behind.
const DRAWER_HEIGHT =
  "[--drawer-tall:calc(100dvh_-_var(--drawer-bottom)_-_var(--drawer-above,0px)_-_env(safe-area-inset-top)_-_max(2rem,var(--drawer-top)))] [--drawer-max:min(50dvh,var(--drawer-tall))] data-[drawer-size=full]:[--drawer-max:var(--drawer-tall)] overscroll-contain **:overscroll-contain data-[vaul-drawer-direction=bottom]:max-h-(--drawer-max) data-[vaul-drawer-direction=top]:mb-24 data-[vaul-drawer-direction=top]:max-h-[80vh]";

const DRAWER_SIDES =
  "data-[vaul-drawer-direction=bottom]:inset-x-(--drawer-gap) data-[vaul-drawer-direction=bottom]:bottom-(--drawer-bottom) data-[vaul-drawer-direction=bottom]:[--initial-transform:calc(100%_+_var(--drawer-bottom))] data-[vaul-drawer-direction=top]:inset-x-(--drawer-gap) data-[vaul-drawer-direction=top]:top-(--drawer-top) data-[vaul-drawer-direction=top]:[--initial-transform:calc(100%_+_var(--drawer-top))] data-[vaul-drawer-direction=left]:top-(--drawer-top) data-[vaul-drawer-direction=left]:bottom-(--drawer-bottom) data-[vaul-drawer-direction=left]:left-(--drawer-gap) data-[vaul-drawer-direction=left]:[--initial-transform:calc(100%_+_var(--drawer-gap))] data-[vaul-drawer-direction=right]:top-(--drawer-top) data-[vaul-drawer-direction=right]:bottom-(--drawer-bottom) data-[vaul-drawer-direction=right]:right-(--drawer-gap) data-[vaul-drawer-direction=right]:[--initial-transform:calc(100%_+_var(--drawer-gap))]";

// A Select list that is open inside the drawer.
const OPEN_LIST = '[data-slot="select-content"][data-open]';

/**
 * Notes what had the focus as the drawer opens. An insertion effect runs
 * before an `autoFocus` field in the drawer can take the focus.
 */
function RememberOpener({
  opener,
}: {
  opener: React.RefObject<Element | null>;
}) {
  useInsertionEffect(() => {
    opener.current = document.activeElement;
  }, [opener]);
  return null;
}

/** Gives the focus back to `opener`; false when that is not possible. */
function returnFocus(opener: Element | null) {
  const { activeElement, body } = document;
  if (activeElement && activeElement !== body) {
    // Something that opened as the drawer closed has the focus already.
    return true;
  }
  if (
    !(opener instanceof HTMLElement && opener.isConnected) ||
    opener === body
  ) {
    return false;
  }
  opener.focus({ preventScroll: true });
  return true;
}

/**
 * The bar at the top of a bottom drawer. It carries the touch moves of the
 * whole drawer, and a tap on it changes the height. Its label follows the
 * height; on a drawer that cannot grow it is only a bar.
 */
function DrawerHandle() {
  const handle = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const drawer = handle.current?.closest<HTMLElement>("[data-vaul-drawer]");
    if (drawer?.dataset.vaulDrawerDirection !== "bottom") {
      return;
    }
    return attachDrawerTouch(drawer, {
      close: () => closer.current?.click(),
    });
  }, []);

  return (
    <>
      <button
        aria-label="Make taller"
        className="relative mx-auto mt-4 hidden h-1.5 w-[100px] shrink-0 cursor-default touch-none rounded-full bg-muted outline-none before:absolute before:-inset-x-8 before:-top-6 before:-bottom-2 focus-visible:ring-3 focus-visible:ring-ring/30 data-grows:cursor-pointer data-grows:bg-muted-foreground/30 group-data-[vaul-drawer-direction=bottom]/drawer-content:block"
        data-drawer-handle=""
        ref={handle}
        type="button"
      />
      <DrawerPrimitive.Close
        hidden
        // Not a click for the card or row the drawer was opened from.
        onClick={(event) => event.stopPropagation()}
        ref={closer}
        tabIndex={-1}
      />
    </>
  );
}

function DrawerContent({
  className,
  children,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onEscapeKeyDown,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Content>) {
  const opener = useRef<Element | null>(null);
  const [popups, setPopups] = useState<HTMLElement | null>(null);

  return (
    <DrawerPortal data-slot="drawer-portal">
      <DrawerOverlay />
      <DrawerPrimitive.Content
        className={cn(
          "group/drawer-content fixed z-50 flex h-auto flex-col overflow-hidden rounded-4xl border border-border bg-popover bg-clip-padding p-2 text-sm shadow-xl outline-none data-[vaul-drawer-direction=left]:w-3/4 data-[vaul-drawer-direction=right]:w-3/4 data-[vaul-drawer-direction=left]:sm:max-w-sm data-[vaul-drawer-direction=right]:sm:max-w-sm",
          DRAWER_CARD,
          DRAWER_HEIGHT,
          DRAWER_SIDES,
          className
        )}
        data-slot="drawer-content"
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          // Vaul only knows a DrawerTrigger. Most drawers are opened by a
          // button of the page, which gets the focus back here.
          if (!event.defaultPrevented && returnFocus(opener.current)) {
            event.preventDefault();
          }
        }}
        onEscapeKeyDown={(event) => {
          onEscapeKeyDown?.(event);
          // Escape closes an open list first, then the drawer.
          if (popups?.querySelector(OPEN_LIST)) {
            event.preventDefault();
          }
        }}
        onOpenAutoFocus={(event) => {
          onOpenAutoFocus?.(event);
          // Vaul leaves the focus on the page behind. The drawer itself takes
          // it, not its first field, so no phone keyboard pops up.
          if (!event.defaultPrevented) {
            (event.currentTarget as HTMLElement).focus({ preventScroll: true });
          }
        }}
        {...props}
      >
        <RememberOpener opener={opener} />
        <DrawerHandle />
        <DrawerPopupContext.Provider value={popups}>
          {children}
        </DrawerPopupContext.Provider>
        <div className="contents" data-vaul-no-drag="" ref={setPopups} />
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
