/** Dates of scheduled posts, always in the time zone of this computer. */

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEK = 7;
const MORNING = 9;
const YEARS_AROUND = 2;

const pad = (value: number) => String(value).padStart(2, "0");

/** The day as an address and a key can hold it: 2027-01-05. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The start of a day. Null for text that is no day near today. */
export function readDay(key: string | null, now: Date): Date | null {
  const match = DAY_KEY.exec(key ?? "");
  if (!match) {
    return null;
  }
  const day = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3])
  );
  const near = Math.abs(day.getFullYear() - now.getFullYear()) <= YEARS_AROUND;
  return near && dayKey(day) === key ? day : null;
}

export function addDays(day: Date, amount: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + amount);
}

/** The first day of a month some months away. */
export function addMonths(day: Date, amount: number): Date {
  return new Date(day.getFullYear(), day.getMonth() + amount, 1);
}

/** The whole weeks, from Monday on, that show the month of a day. */
export function monthDays(day: Date): Date[] {
  const first = addMonths(day, 0);
  const before = (first.getDay() + WEEK - 1) % WEEK;
  const length = new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate();
  const cells = Math.ceil((before + length) / WEEK) * WEEK;
  return Array.from({ length: cells }, (_, index) =>
    addDays(first, index - before)
  );
}

/** What a date and time field holds: 2027-01-05T09:00. */
export function toField(date: Date): string {
  return `${dayKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromField(value: string): Date | null {
  const date = new Date(value);
  return value && !Number.isNaN(date.getTime()) ? date : null;
}

/** About an hour from now, on a round five minutes. */
export function inAnHour(now: Date): Date {
  const step = 5 * 60_000;
  return new Date(Math.ceil((now.getTime() + 12 * step) / step) * step);
}

export function tomorrowMorning(now: Date): Date {
  const day = addDays(now, 1);
  day.setHours(MORNING);
  return day;
}

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  weekday: "long",
  year: "numeric",
});
const MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
});
const SHORT_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  weekday: "short",
  year: "numeric",
});
const TIME = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});

export const formatDay = (date: Date) => DAY.format(date);
export const formatMonth = (date: Date) => MONTH.format(date);
export const formatTime = (date: Date) => TIME.format(date);
export const formatMoment = (date: Date) =>
  `${SHORT_DAY.format(date)}, ${TIME.format(date)}`;

/** The name of the time zone, such as Europe/Berlin. */
export function zoneName(): string {
  return new Intl.DateTimeFormat()
    .resolvedOptions()
    .timeZone.replaceAll("_", " ");
}
