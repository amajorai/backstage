"use client";

import { CheckIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import * as React from "react";
import { createPortal } from "react-dom";
import { useIsMobile } from "../../hooks/use-mobile";
import { cn } from "../../lib/utils";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "./drawer";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu";

/**
 * DropDrawer: a dropdown menu on an iPad or a computer, a bottom drawer on a
 * phone (below 768px), from the same parts. A submenu is a second page of
 * the drawer, with a back button in its pinned header. After
 * github.com/jiaweing/DropDrawer, built on this package's Base UI menu.
 */

interface Page {
  id: string;
  title: string;
}

interface DropDrawerState {
  isMobile: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** The submenu pages opened on top of the main list, last on top. */
  pages: Page[];
  openPage: (page: Page) => void;
  back: () => void;
  /** Where the page on top renders (phone only). */
  pageHost: HTMLElement | null;
  setPageHost: (host: HTMLElement | null) => void;
  /** The trigger's label, read out as the drawer's name. */
  label: string;
  setLabel: (label: string) => void;
}

const DropDrawerContext = React.createContext<DropDrawerState | null>(null);

function useDropDrawer() {
  const state = React.useContext(DropDrawerContext);
  if (!state) {
    throw new Error("DropDrawer parts must be inside <DropDrawer>.");
  }
  return state;
}

/** The submenu a part is in, if any. */
const SubContext = React.createContext<string | null>(null);

/** The value and setter of the radio group an item is in (phone only). */
const RadioContext = React.createContext<{
  value: unknown;
  onValueChange?: (value: unknown) => void;
} | null>(null);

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

// A row in the drawer: big enough to tap, with the pressed state as the
// feedback a hover gives on a wide window.
const ROW =
  "relative flex min-h-11 w-full cursor-default select-none items-center gap-3 rounded-2xl px-3 py-2.5 text-left font-medium text-base text-foreground outline-none transition-colors active:bg-foreground/10 focus-visible:bg-foreground/10 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[variant=destructive]:text-destructive data-inset:pl-10 [&_svg:not([class*='size-'])]:size-4.5 [&_svg]:pointer-events-none [&_svg]:shrink-0";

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

type ItemProps = React.ComponentProps<typeof DropdownMenuItem>;

/**
 * A menu item. `onClick` runs on a click or tap; the menu then closes
 * unless `closeOnClick` is false.
 */
function DropDrawerItem({
  className,
  inset,
  variant = "default",
  disabled,
  onClick,
  closeOnClick = true,
  render,
  children,
  ...props
}: ItemProps) {
  const { isMobile, setOpen } = useDropDrawer();
  if (!isMobile) {
    return (
      <DropdownMenuItem
        className={className}
        closeOnClick={closeOnClick}
        disabled={disabled}
        inset={inset}
        onClick={onClick}
        render={render}
        variant={variant}
        {...props}
      >
        {children}
      </DropdownMenuItem>
    );
  }

  const select = (event: React.MouseEvent<HTMLElement>) => {
    if (disabled) {
      event.preventDefault();
      return;
    }
    (onClick as ((e: React.MouseEvent<HTMLElement>) => void) | undefined)?.(
      event
    );
    if (closeOnClick) {
      setOpen(false);
    }
  };
  // Base UI's own item options mean nothing on a plain row.
  const { label: _label, nativeButton: _native, ...native } = props;
  const rowProps = {
    ...(native as React.HTMLAttributes<HTMLElement>),
    "aria-disabled": disabled || undefined,
    className: cn(ROW, typeof className === "string" ? className : undefined),
    "data-inset": inset || undefined,
    "data-slot": "dropdown-menu-item",
    "data-variant": variant,
    onClick: select,
    role: "menuitem",
  };
  if (React.isValidElement(render)) {
    // A link item (`render={<a href=... />}`) stays a link.
    return React.cloneElement(
      render as React.ReactElement<Record<string, unknown>>,
      rowProps,
      children
    );
  }
  return (
    <button disabled={disabled} type="button" {...rowProps}>
      {children}
    </button>
  );
}

function DropDrawerCheckboxItem({
  className,
  checked,
  onCheckedChange,
  disabled,
  inset,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuCheckboxItem>) {
  const { isMobile } = useDropDrawer();
  if (!isMobile) {
    return (
      <DropdownMenuCheckboxItem
        checked={checked}
        className={className}
        disabled={disabled}
        inset={inset}
        onCheckedChange={onCheckedChange}
        {...props}
      >
        {children}
      </DropdownMenuCheckboxItem>
    );
  }
  return (
    <button
      aria-checked={!!checked}
      className={cn(ROW, "pr-10", typeof className === "string" && className)}
      data-inset={inset || undefined}
      data-slot="dropdown-menu-checkbox-item"
      disabled={disabled}
      onClick={(event) =>
        onCheckedChange?.(
          !checked,
          event as unknown as Parameters<
            NonNullable<typeof onCheckedChange>
          >[1]
        )
      }
      role="menuitemcheckbox"
      type="button"
    >
      {children}
      {checked ? <CheckIcon className="absolute right-3" /> : null}
    </button>
  );
}

function DropDrawerRadioGroup({
  value,
  onValueChange,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuRadioGroup>) {
  const { isMobile } = useDropDrawer();
  if (!isMobile) {
    return (
      <DropdownMenuRadioGroup
        onValueChange={onValueChange}
        value={value}
        {...props}
      >
        {children}
      </DropdownMenuRadioGroup>
    );
  }
  return (
    <RadioContext.Provider
      value={{
        value,
        onValueChange: onValueChange as ((v: unknown) => void) | undefined,
      }}
    >
      <div className="flex flex-col gap-0.5" role="group">
        {children}
      </div>
    </RadioContext.Provider>
  );
}

function DropDrawerRadioItem({
  className,
  value,
  disabled,
  inset,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuRadioItem>) {
  const { isMobile } = useDropDrawer();
  const radio = React.useContext(RadioContext);
  if (!isMobile) {
    return (
      <DropdownMenuRadioItem
        className={className}
        disabled={disabled}
        inset={inset}
        value={value}
        {...props}
      >
        {children}
      </DropdownMenuRadioItem>
    );
  }
  const checked = radio?.value === value;
  return (
    <button
      aria-checked={checked}
      className={cn(ROW, "pr-10", typeof className === "string" && className)}
      data-inset={inset || undefined}
      data-slot="dropdown-menu-radio-item"
      disabled={disabled}
      onClick={() => radio?.onValueChange?.(value)}
      role="menuitemradio"
      type="button"
    >
      {children}
      {checked ? <CheckIcon className="absolute right-3" /> : null}
    </button>
  );
}

function DropDrawerLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<typeof DropdownMenuLabel>) {
  const { isMobile } = useDropDrawer();
  if (!isMobile) {
    return <DropdownMenuLabel className={className} inset={inset} {...props} />;
  }
  const { children } = props;
  return (
    <div
      className={cn(
        "px-3 pt-3 pb-1 font-medium text-muted-foreground text-xs data-inset:pl-10",
        typeof className === "string" && className
      )}
      data-inset={inset || undefined}
      data-slot="dropdown-menu-label"
    >
      {children}
    </div>
  );
}

function DropDrawerSeparator({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuSeparator>) {
  const { isMobile } = useDropDrawer();
  if (!isMobile) {
    return <DropdownMenuSeparator className={className} {...props} />;
  }
  return (
    <div
      aria-hidden
      className="mx-3 my-1 h-px shrink-0 bg-border/60"
      data-slot="dropdown-menu-separator"
    />
  );
}

function DropDrawerGroup({
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuGroup>) {
  const { isMobile } = useDropDrawer();
  if (!isMobile) {
    return <DropdownMenuGroup {...props}>{children}</DropdownMenuGroup>;
  }
  return (
    <div className="flex flex-col gap-0.5" role="group">
      {children}
    </div>
  );
}

function DropDrawerShortcut({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuShortcut>) {
  const { isMobile } = useDropDrawer();
  // A phone has no keyboard to press it on.
  if (isMobile) {
    return null;
  }
  return <DropdownMenuShortcut className={className} {...props} />;
}

function DropDrawerSub({
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuSub>) {
  const { isMobile } = useDropDrawer();
  const id = React.useId();
  return (
    <SubContext.Provider value={id}>
      {isMobile ? children : <DropdownMenuSub {...props}>{children}</DropdownMenuSub>}
    </SubContext.Provider>
  );
}

function textOf(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(textOf).join(" ").trim();
  }
  if (React.isValidElement(node)) {
    return textOf((node.props as { children?: React.ReactNode }).children);
  }
  return "";
}

function DropDrawerSubTrigger({
  className,
  inset,
  disabled,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuSubTrigger>) {
  const { isMobile, openPage } = useDropDrawer();
  const sub = React.useContext(SubContext);
  if (!isMobile) {
    return (
      <DropdownMenuSubTrigger
        className={className}
        disabled={disabled}
        inset={inset}
        {...props}
      >
        {children}
      </DropdownMenuSubTrigger>
    );
  }
  return (
    <button
      aria-haspopup="menu"
      className={cn(ROW, typeof className === "string" && className)}
      data-inset={inset || undefined}
      data-slot="dropdown-menu-sub-trigger"
      disabled={disabled}
      onClick={() => {
        if (sub) {
          openPage({ id: sub, title: textOf(children) });
        }
      }}
      role="menuitem"
      type="button"
    >
      {children}
      <ChevronRightIcon className="ml-auto text-muted-foreground" />
    </button>
  );
}

function DropDrawerSubContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuSubContent>) {
  const { isMobile, pages, pageHost } = useDropDrawer();
  const sub = React.useContext(SubContext);
  if (!isMobile) {
    return (
      <DropdownMenuSubContent className={className} {...props}>
        {children}
      </DropdownMenuSubContent>
    );
  }
  // On a phone the submenu is a page of the drawer: it renders into the
  // page area while it is the page on top.
  if (!(sub && pageHost) || pages[pages.length - 1]?.id !== sub) {
    return null;
  }
  return createPortal(children, pageHost);
}

export {
  DropDrawer,
  DropDrawerCheckboxItem,
  DropDrawerContent,
  DropDrawerGroup,
  DropDrawerItem,
  DropDrawerLabel,
  DropDrawerRadioGroup,
  DropDrawerRadioItem,
  DropDrawerSeparator,
  DropDrawerShortcut,
  DropDrawerSub,
  DropDrawerSubContent,
  DropDrawerSubTrigger,
  DropDrawerTrigger,
  useDropDrawer,
};
