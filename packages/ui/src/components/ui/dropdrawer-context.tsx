"use client";

import * as React from "react";

export interface Page {
  id: string;
  title: string;
}

export interface DropDrawerState {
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

export const DropDrawerContext = React.createContext<DropDrawerState | null>(
  null
);

export function useDropDrawer() {
  const state = React.useContext(DropDrawerContext);
  if (!state) {
    throw new Error("DropDrawer parts must be inside <DropDrawer>.");
  }
  return state;
}

/** The submenu a part is in, if any. */
export const SubContext = React.createContext<string | null>(null);

/** The value and setter of the radio group an item is in (phone only). */
export const RadioContext = React.createContext<{
  value: unknown;
  onValueChange?: (value: unknown) => void;
} | null>(null);

// A row in the drawer: big enough to tap, with the pressed state as the
// feedback a hover gives on a wide window.
export const ROW =
  "relative flex min-h-11 w-full cursor-default select-none items-center gap-3 rounded-2xl px-3 py-2.5 text-left font-medium text-base text-foreground outline-none transition-colors active:bg-foreground/10 focus-visible:bg-foreground/10 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[variant=destructive]:text-destructive data-inset:pl-10 [&_svg:not([class*='size-'])]:size-4.5 [&_svg]:pointer-events-none [&_svg]:shrink-0";
