const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days since a past timestamp (0 on the same day). */
export function daysSince(timestamp: number, now = Date.now()): number {
  return Math.floor((now - timestamp) / DAY_MS);
}

/** Days left until a future timestamp, rounded up and never below 0. */
export function daysUntil(timestamp: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((timestamp - now) / DAY_MS));
}

/** "Today", "Yesterday" or "N days ago" for a past timestamp. */
export function relativeDayLabel(timestamp: number, now = Date.now()): string {
  const days = daysSince(timestamp, now);
  if (days === 0) {
    return "Today";
  }
  if (days === 1) {
    return "Yesterday";
  }
  return `${days} days ago`;
}
