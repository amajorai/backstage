"use client";

import { createContext, useContext } from "react";

export type CredenzaVariant = "dialog" | "alert" | "popover" | "sheet";

export const CredenzaContext = createContext<{
  isMobile: boolean;
  variant: CredenzaVariant;
  side: "left" | "right";
}>({ isMobile: false, variant: "dialog", side: "right" });

export function useCredenza() {
  return useContext(CredenzaContext);
}
