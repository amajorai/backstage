"use client";

import { ChevronLeftIcon } from "lucide-react";
import * as React from "react";
import { useIsMobile } from "../../hooks/use-mobile";
import { cn } from "../../lib/utils";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "./drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import {
  DropDrawerContext,
  type DropDrawerState,
  type Page,
  useDropDrawer,
} from "./dropdrawer-context";

export {
  DropDrawerCheckboxItem,
  DropDrawerGroup,
  DropDrawerItem,
  DropDrawerLabel,
  DropDrawerRadioGroup,
  DropDrawerRadioItem,
  DropDrawerSeparator,
} from "./dropdrawer-items";
export {
  DropDrawerShortcut,
  DropDrawerSub,
  DropDrawerSubContent,
  DropDrawerSubTrigger,
} from "./dropdrawer-sub";
export { useDropDrawer };

/**
 * DropDrawer: a dropdown menu on an iPad or a computer, a bottom drawer on a
 * phone (below 768px), from the same parts. A submenu is a second page of
 * the drawer, with a back button in its pinned header. After
 * github.com/jiaweing/DropDrawer, built on this package's Base UI menu.
 */

function DropDrawer({
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  modal,
  children,
}: {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Whether the desktop menu blocks the page while open. */
  modal?: boolean;
  children?: React.ReactNode;
}) {
  const isMobile = useIsMobile();
  const [ownOpen, setOwnOpen] = React.useState(defaultOpen);
  const open = openProp ?? ownOpen;
  const [pages, setPages] = React.useState<Page[]>([]);
  const [pageHost, setPageHost] = React.useState<HTMLElement | null>(null);
  const [label, setLabel] = React.useState("");

  const setOpen = React.useCallback(
    (next: boolean) => {
      if (openProp === undefined) {
        setOwnOpen(next);
      }
      if (!next) {
        setPages([]);
      }
      onOpenChange?.(next);
    },
    [openProp, onOpenChange]
  );

  const state = React.useMemo<DropDrawerState>(
    () => ({
      isMobile,
      open,
      setOpen,
      pages,
      openPage: (page) => setPages((stack) => [...stack, page]),
      back: () => setPages((stack) => stack.slice(0, -1)),
      pageHost,
      setPageHost,
      label,
      setLabel,
    }),
    [isMobile, open, setOpen, pages, pageHost, label]
  );

  return (
    <DropDrawerContext.Provider value={state}>
      {isMobile ? (
        <Drawer onOpenChange={setOpen} open={open}>
          {children}
        </Drawer>
      ) : (
        <DropdownMenu
          modal={modal}
          onOpenChange={(next) => setOpen(next)}
          open={open}
        >
          {children}
        </DropdownMenu>
      )}
    </DropDrawerContext.Provider>
  );
}

type TriggerProps = React.ComponentProps<"button"> & {
  /** Use the single child element as the trigger. */
  asChild?: boolean;
  /** The element to use as the trigger. */
  render?: React.ReactElement;
};

function DropDrawerTrigger({
  asChild,
  render,
  children,
  onClick,
  ...props
}: TriggerProps) {
  const { isMobile, open, setOpen, setLabel } = useDropDrawer();

  if (!isMobile) {
    return (
      <DropdownMenuTrigger
        asChild={asChild}
        onClick={onClick}
        render={render}
        {...props}
      >
        {children}
      </DropdownMenuTrigger>
    );
  }

  // A tap opens the drawer. The trigger keeps the attributes a menu
  // trigger has, so it looks and reads the same as on a wide window.
  const openDrawer = (event: React.MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    if (event.defaultPrevented) {
      return;
    }
    const target = event.currentTarget;
    setLabel(
      target.getAttribute("aria-label") ??
        target.getAttribute("title") ??
        target.textContent?.trim() ??
        ""
    );
    setOpen(true);
  };
  const triggerProps = {
    "aria-expanded": open,
    "aria-haspopup": "menu" as const,
    "data-popup-open": open ? "" : undefined,
    "data-slot": "dropdown-menu-trigger",
    ...props,
  };

  let element: React.ReactElement | undefined = render;
  if (!element && asChild && React.isValidElement(children)) {
    element = children;
  }
  if (element) {
    const own = element.props as {
      onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
      className?: string;
      children?: React.ReactNode;
    };
    return React.cloneElement(
      element as React.ReactElement<Record<string, unknown>>,
      {
        ...triggerProps,
        className: cn(own.className, props.className),
        onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
          own.onClick?.(event);
          openDrawer(event);
        },
      },
      render && children !== undefined ? children : own.children
    );
  }
  return (
    <button onClick={openDrawer} type="button" {...triggerProps}>
      {children}
    </button>
  );
}

function DropDrawerContent({
  className,
  drawerClassName,
  title,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuContent> & {
  /** Classes for the phone drawer only. */
  drawerClassName?: string;
  /** The drawer's name; the trigger's label when left out. */
  title?: string;
}) {
  const { isMobile, pages, back, setPageHost, label } = useDropDrawer();

  if (!isMobile) {
    return (
      <DropdownMenuContent className={className} {...props}>
        {children}
      </DropdownMenuContent>
    );
  }

  const page = pages[pages.length - 1];
  const name = title ?? (label || "Menu");
  return (
    <DrawerContent
      className={cn("max-w-none sm:max-w-none", drawerClassName)}
      data-slot="dropdrawer-content"
    >
      {page ? (
        <DrawerHeader className="flex-row items-center gap-1 px-2 pt-2 pb-1">
          <button
            aria-label="Back"
            className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground active:bg-foreground/10"
            onClick={back}
            type="button"
          >
            <ChevronLeftIcon className="size-5" />
          </button>
          <DrawerTitle className="min-w-0 flex-1 truncate text-left">
            {page.title}
          </DrawerTitle>
          <span className="size-10 shrink-0" />
        </DrawerHeader>
      ) : (
        <DrawerTitle className="sr-only">{name}</DrawerTitle>
      )}
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pt-2 pb-1"
        data-slot="dropdrawer-body"
      >
        {/* The main list stays mounted under a submenu page, so the
            submenus inside it keep their state. */}
        <div
          className={cn(
            "flex flex-col gap-0.5",
            page
              ? "hidden"
              : "fade-in-0 slide-in-from-left-4 animate-in duration-200"
          )}
          role="menu"
        >
          {children}
        </div>
        <div
          className={cn(
            "flex flex-col gap-0.5",
            page
              ? "fade-in-0 slide-in-from-right-4 animate-in duration-200"
              : "hidden"
          )}
          key={page?.id ?? "main"}
          ref={setPageHost}
          role="menu"
        />
      </div>
    </DrawerContent>
  );
}

export { DropDrawer, DropDrawerContent, DropDrawerTrigger };
