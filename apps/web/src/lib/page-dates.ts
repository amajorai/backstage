import pageDates from "../../page-dates.json";
import type { SitePath } from "./site-pages";

/**
 * The date each public page last changed, from the Git history of its
 * source files (site-pages.ts). Vercel builds from a shallow clone, which
 * would date every page at the one commit it has, so the dates are written
 * to page-dates.json by `bun run page-dates` and committed with the change.
 */
export const PAGE_DATES_FILE = "page-dates.json";

export type PageDates = Partial<Record<SitePath, string>>;

/** The dates in page-dates.json. */
export const COMMITTED_DATES: PageDates = pageDates;

/** A page's committed date, or undefined when it has none or a bad one. */
export function pageDate(
  path: SitePath,
  dates: PageDates = COMMITTED_DATES
): Date | undefined {
  const iso = dates[path];
  if (!iso) {
    return;
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** The later of the dates given, ignoring missing ones. */
export function latestDate(
  ...dates: Array<Date | undefined>
): Date | undefined {
  let latest: Date | undefined;
  for (const date of dates) {
    if (date && (!latest || date.getTime() > latest.getTime())) {
      latest = date;
    }
  }
  return latest;
}

/**
 * A commit made right after `bun run page-dates --staged` is dated seconds
 * later than the file says, so dates this close count as the same.
 */
export const DATE_TOLERANCE_MS = 60 * 60 * 1000;

/** Pages whose committed date is missing, extra or off from the Git date. */
export function stalePages(expected: PageDates, actual: PageDates): string[] {
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  return [...keys].sort().filter((key) => {
    const want = expected[key as SitePath];
    const have = actual[key as SitePath];
    if (want === undefined || have === undefined) {
      return true;
    }
    const gap = Math.abs(Date.parse(want) - Date.parse(have));
    return Number.isNaN(gap) || gap > DATE_TOLERANCE_MS;
  });
}
