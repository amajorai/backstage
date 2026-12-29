export type SiteTheme = "dark" | "light";

/** The theme the site shows right now: the light switch, else the system. */
export function siteTheme(from: Element): SiteTheme {
  const chosen = from.closest<HTMLElement>(".bh")?.dataset.theme;
  if (chosen === "light" || chosen === "dark") {
    return chosen;
  }
  return window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}
