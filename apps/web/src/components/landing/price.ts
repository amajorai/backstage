// The price of Backstage Lifetime, in USD. Plain data and pure functions, so
// server code (metadata, structured data, llms.txt) and client code read the
// same numbers. Keep in step with the Polar product and its launch discount.

/** The list price of the Polar product. */
export const LIST_PRICE = 69;

/** What a buyer pays while the launch discount (code BACKSTAGE29) runs. */
export const LAUNCH_PRICE = 29;

/**
 * The last moment of the launch discount: 16 Dec 2026, 23:59:59 SGT. Polar's
 * discount ends at the same instant, so the site flips to the list price by
 * itself, with no deploy.
 */
export const LAUNCH_ENDS_AT = Date.UTC(2026, 11, 16, 15, 59, 59);

/** The end date as people read it. */
export const LAUNCH_ENDS_LABEL = "16 Dec";

/** Whether the launch price applies at `now` (milliseconds since the epoch). */
export function isLaunchPrice(now: number = Date.now()): boolean {
  return now <= LAUNCH_ENDS_AT;
}

/** What a buyer pays at `now`. */
export function priceAt(now: number = Date.now()): number {
  return isLaunchPrice(now) ? LAUNCH_PRICE : LIST_PRICE;
}

/** The price with its anchor, such as "$69, $29 until 16 Dec". */
export function priceAnchor(launch: boolean): string {
  return launch
    ? `$${LIST_PRICE}, $${LAUNCH_PRICE} until ${LAUNCH_ENDS_LABEL}`
    : `$${LIST_PRICE}`;
}

/** The ISO date-time the launch price ends, for schema.org priceValidUntil. */
export const LAUNCH_ENDS_ISO = new Date(LAUNCH_ENDS_AT).toISOString();
