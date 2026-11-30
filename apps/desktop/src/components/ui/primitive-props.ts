import type { ComponentProps } from "react";

/** Props of a div part that can hand its props to its child instead (Radix Slot). */
export interface DivProps extends ComponentProps<"div"> {
  asChild?: boolean;
}

/** Reading direction passed to direction-aware parts. */
export type Direction = "ltr" | "rtl";
