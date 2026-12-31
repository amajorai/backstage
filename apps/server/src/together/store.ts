import type { Collection, Db } from "mongodb";
import type { TogetherConfig } from "./config.js";

/** A computer that came in with the pass of a host. */
export interface GuestEntry {
  expiresAt: Date;
  id: string;
}

/** A computer that hosts or edits with a seat, and the guests it let in. */
export interface HostEntry {
  expiresAt: Date;
  guests: GuestEntry[];
  id: string;
}

/**
 * One seat and every computer that may use our relay because of it. All in
 * one document, so no two requests can get past a limit together, and freeing
 * the seat ends everything at once.
 */
export interface SeatDoc {
  /** `seatIdOf` the activation. */
  _id: string;
  /** Oldest first. */
  endpoints: HostEntry[];
  expiresAt: Date;
  /** Freed by the owner. Stays a while, so a late request cannot undo it. */
  released: boolean;
  team: string;
}

/** A license key and activation that were good before, as a hash. */
export interface KnownDoc {
  _id: string;
  expiresAt: Date;
  licenseKeyId: string;
}

export interface RateDoc {
  _id: string;
  count: number;
  expiresAt: Date;
}

export interface Together {
  config: TogetherConfig;
  fetch: typeof fetch;
  known: Collection<KnownDoc>;
  now: () => Date;
  /** Polar's id of our organization, once a key told it. */
  organizationId: string | null;
  rates: Collection<RateDoc>;
  seats: Collection<SeatDoc>;
}

export function openTogether(
  db: Db,
  config: TogetherConfig,
  options: { fetch?: typeof fetch; now?: () => Date } = {}
): Together {
  return {
    config,
    fetch: options.fetch ?? fetch,
    known: db.collection("together_known"),
    now: options.now ?? (() => new Date()),
    organizationId: null,
    rates: db.collection("together_rates"),
    seats: db.collection("together_seats"),
  };
}

/** Makes the indexes. Safe to run on every start and by two servers at once. */
export async function prepareTogether({ known, rates, seats }: Together) {
  await Promise.all([
    seats.createIndex({ "endpoints.id": 1 }),
    seats.createIndex({ "endpoints.guests.id": 1 }),
    seats.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    known.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    rates.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]);
}

/**
 * Runs an upsert again when another request made the same document at the same
 * moment. The second run finds it there.
 */
export async function upsert<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === 11_000) {
      return await run();
    }
    throw error;
  }
}
