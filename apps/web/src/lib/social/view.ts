import { FILTERS, type Filter } from "./status";

export type Layout = "calendar" | "list";

/** How the posts page is set, as far as people choose it. */
export interface View {
  filter: Filter;
  layout: Layout;
}

export const PLAIN_VIEW: View = { filter: "all", layout: "list" };

const SAVED = "backstage-social-view";

const isFilter = (value: unknown): value is Filter =>
  FILTERS.includes(value as Filter);

/** The view an address asks for. Null when it says nothing about it. */
export function viewFrom(query: URLSearchParams): View | null {
  const filter = query.get("show");
  const layout = query.get("view");
  if (filter === null && layout === null) {
    return null;
  }
  return {
    filter: isFilter(filter) ? filter : PLAIN_VIEW.filter,
    layout: layout === "calendar" ? "calendar" : "list",
  };
}

/** The address of a view. Both parts are named, so a shared link is exact. */
export function viewQuery(view: View, day: string | null): string {
  const query = new URLSearchParams({ show: view.filter, view: view.layout });
  if (view.layout === "calendar" && day) {
    query.set("day", day);
  }
  return `?${query}`;
}

export const savedView = {
  read: (): View => {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED) ?? "null");
      return {
        filter: isFilter(saved?.filter) ? saved.filter : PLAIN_VIEW.filter,
        layout: saved?.layout === "calendar" ? "calendar" : "list",
      };
    } catch {
      return PLAIN_VIEW;
    }
  },
  write: (view: View) => localStorage.setItem(SAVED, JSON.stringify(view)),
};
