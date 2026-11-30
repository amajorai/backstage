"use client";

import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import {
  type ComponentProps,
  createElement,
  type JSX,
  type JSXElementConstructor,
  type ReactElement,
} from "react";
import { cn } from "@/lib/utils";

type SlotElement =
  | keyof JSX.IntrinsicElements
  | JSXElementConstructor<{ className?: string }>;

/**
 * Builds a sidebar part that renders `component` with a base class and the
 * `data-sidebar` and `data-slot` markers. Caller props come last and win.
 * `markSidebar: false` leaves out `data-sidebar` (the inset only has a slot).
 */
export function createSidebarSlot<T extends SlotElement>(
  component: T,
  name: string,
  baseClassName: string,
  { markSidebar = true }: { markSidebar?: boolean } = {}
) {
  function SidebarSlot({
    className,
    ...props
  }: ComponentProps<T> & { className?: string }) {
    return createElement(component, {
      className: cn(baseClassName, className),
      ...(markSidebar ? { "data-sidebar": name } : {}),
      "data-slot": `sidebar-${name}`,
      ...props,
    });
  }
  SidebarSlot.displayName = `Sidebar(${name})`;
  return SidebarSlot;
}

type RenderTag = "a" | "button" | "div";
type MergeInput<T extends RenderTag> = Parameters<typeof mergeProps<T>>[1];

interface SidebarRenderOptions<T extends RenderTag> {
  tag: T;
  /** Marker name: `data-sidebar={name}` and `data-slot="sidebar-{name}"`. */
  name: string;
  /** Classes merged under the caller's props. */
  className: string;
  props: MergeInput<T>;
  render: useRender.ComponentProps<T>["render"] | ReactElement;
  /** Extra state such as size or active. */
  state?: Record<string, unknown>;
}

/** The `useRender` call shared by every sidebar part that accepts `render`. */
export function useSidebarRender<T extends RenderTag>({
  tag,
  name,
  className,
  props,
  render,
  state,
}: SidebarRenderOptions<T>) {
  return useRender({
    defaultTagName: tag,
    props: mergeProps<T>({ className } as MergeInput<T>, props),
    render,
    state: { slot: `sidebar-${name}`, sidebar: name, ...state },
  });
}
