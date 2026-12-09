// The price of Backstage Lifetime, in USD, as the license page shows it. Twin of
// apps/web/src/components/landing/price.ts: keep both in step with the Polar
// product and its launch discount (code BACKSTAGE29).

export const LIST_PRICE = 69;
export const LAUNCH_PRICE = 29;

/** The last moment of the launch discount: 16 Dec 2026, 23:59:59 SGT. */
export const LAUNCH_ENDS_AT = Date.UTC(2026, 11, 16, 15, 59, 59);
export const LAUNCH_ENDS_LABEL = "16 Dec";

/** Whether the launch price applies at `now` (milliseconds since the epoch). */
export function isLaunchPrice(now: number = Date.now()): boolean {
  return now <= LAUNCH_ENDS_AT;
}
