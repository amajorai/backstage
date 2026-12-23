// Times are stored as moments (epoch milliseconds or ISO text) and get a time
// zone only when they are shown: the one picked in Settings, or this
// computer's. Components read it with `useTimeZone` (hooks/use-time-zone.ts).
// Logs, exports and file names do not go through here.

/** The saved setting that means "this computer's time zone". */
export const AUTO_TIME_ZONE = "auto";

/** The computer's time zone now. Asked again each time, so it can change. */
export const detectTimeZone = (): string =>
  new Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Whether this computer can show times in `zone`. */
export function isTimeZone(zone: string): boolean {
  try {
    return Boolean(new Intl.DateTimeFormat("en-US", { timeZone: zone }));
  } catch {
    return false;
  }
}

/** The zone picked in Settings, or null for Auto and for an unknown zone. */
export const pickedTimeZone = (setting: string): string | null =>
  setting !== AUTO_TIME_ZONE && isTimeZone(setting) ? setting : null;

/** A moment in words, in `timeZone`. The locale is the computer's unless given. */
export const formatInTimeZone = (
  moment: Date | number | string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions = {},
  locale?: string
): string =>
  new Date(moment).toLocaleString(locale, { ...options, timeZone });

const DAY: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "numeric",
  day: "numeric",
};

/** Only the day, written the computer's way. */
export const formatDayInTimeZone = (
  moment: Date | number | string,
  timeZone: string
): string => formatInTimeZone(moment, timeZone, DAY);

/** Whether two moments fall on the same calendar day in `timeZone`. */
export const isSameDayInTimeZone = (
  a: Date,
  b: Date,
  timeZone: string
): boolean =>
  formatInTimeZone(a, timeZone, DAY, "en-US") ===
  formatInTimeZone(b, timeZone, DAY, "en-US");

/** How far a zone is from UTC on `date`, such as "GMT+8"; "" if unknown. */
export function timeZoneOffset(zone: string, date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      timeZoneName: "shortOffset",
    }).formatToParts(date);
    return parts.find((part) => part.type === "timeZoneName")?.value ?? "";
  } catch {
    // An older system web view does not know "shortOffset".
    return "";
  }
}

/** Zones that web views still list under a city's former name. */
const CURRENT_NAMES: Record<string, string> = {
  "America/Godthab": "America/Nuuk",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Europe/Kiev": "Europe/Kyiv",
};

/** A zone's name for people: "America/New York". */
export const timeZoneLabel = (zone: string): string =>
  (CURRENT_NAMES[zone] ?? zone).replaceAll("_", " ");

export interface TimeZoneOption {
  label: string;
  offset: string;
  zone: string;
}

/** Every zone this computer knows, and those in `extra`, by name. */
export function listTimeZones(extra: string[] = []): TimeZoneOption[] {
  // Missing in older system web views; `extra` still gives a usable list.
  const known =
    typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone")
      : [];
  return [...new Set([...known, "UTC", ...extra])]
    .map((zone) => ({
      zone,
      label: timeZoneLabel(zone),
      offset: timeZoneOffset(zone),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

const SPACES = /\s+/;

/** The zones whose name or offset holds every word of `query`. */
export function findTimeZones(
  options: TimeZoneOption[],
  query: string
): TimeZoneOption[] {
  const words = query.toLowerCase().split(SPACES).filter(Boolean);
  if (words.length === 0) {
    return options;
  }
  return options.filter(({ zone, label, offset }) => {
    const text =
      `${zone} ${label} ${offset} ${offset.replace("GMT", "UTC")}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/**
 * The computer's time zone as a store. It is read again when the window gets
 * the focus or becomes visible, so a change of zone while the app is open
 * shows the next time someone looks at it.
 */
export function createTimeZoneWatcher(detect = detectTimeZone) {
  let current = detect();
  return {
    read: () => current,
    subscribe: (onChange: () => void) => {
      const check = () => {
        current = detect();
        onChange();
      };
      check();
      window.addEventListener("focus", check);
      document.addEventListener("visibilitychange", check);
      return () => {
        window.removeEventListener("focus", check);
        document.removeEventListener("visibilitychange", check);
      };
    },
  };
}
