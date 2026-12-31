import { LocalTime } from "@/components/local-time";

const DAY: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "long",
  year: "numeric",
};

/** The day of `iso`, such as "20 December 2026"; "" when it is not a date. */
export function releaseDay(iso: string | undefined, timeZone?: string): string {
  const date = new Date(iso ?? "");
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-GB", { ...DAY, timeZone });
}

/** The day a release came out, in the visitor's time zone. */
export function ReleaseDay({ iso }: { iso: string }) {
  return <LocalTime format={DAY} iso={iso} />;
}
