"use client";

import { ChevronRightIcon } from "lucide-react";
import * as React from "react";
import { createPortal } from "react-dom";
import { cn } from "../../lib/utils";
import {
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "./dropdown-menu";
import { ROW, SubContext, useDropDrawer } from "./dropdrawer-context";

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
      {isMobile ? (
        (children as React.ReactNode)
      ) : (
        <DropdownMenuSub {...props}>{children}</DropdownMenuSub>
      )}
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
  DropDrawerShortcut,
  DropDrawerSub,
  DropDrawerSubContent,
  DropDrawerSubTrigger,
};
