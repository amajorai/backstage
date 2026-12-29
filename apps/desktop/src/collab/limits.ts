// Limits on what another peer may send. Every message comes over the network
// from someone else's computer, so its size, its rate and its texts are
// bounded before anything is kept or shown. The Rust transport has the same
// frame limit (`src-tauri/src/collab/limits.rs`); keep the two equal.

import type { Clock } from "@/collab/clock";

/** Largest message, snapshot included. */
export const MAX_FRAME_BYTES = 8 * 1024 * 1024;
/** Largest JSON header of a message. */
export const MAX_HEADER_BYTES = 16 * 1024;
/** Longest name a peer may have (characters); the display cuts it further. */
export const MAX_NAME_LENGTH = 64;
/** Longest peer id or clip id in a message (characters). */
export const MAX_ID_LENGTH = 128;
/** Longest activity hint ("trimming"). */
export const MAX_ACTIVITY_LENGTH = 64;
/** Messages kept from a peer that has not said hello yet. */
export const MAX_HELD_MESSAGES = 64;

export interface RateLimit {
  /** Messages that may come at once. */
  burst: number;
  perSecond: number;
}

/** Presence: twice what an app sends (about 15 per second). */
export const PRESENCE_RATE: RateLimit = { burst: 30, perSecond: 30 };
/**
 * Messages that make this app export a whole document: a hello and a request
 * for a snapshot. One of each per connection is normal.
 */
export const SYNC_RATE: RateLimit = { burst: 10, perSecond: 1 };

/** Token bucket: `burst` at once, then `perSecond`. */
export class RateLimiter {
  private readonly clock: Clock;
  private readonly limit: RateLimit;
  private tokens: number;
  private updatedAt: number;

  constructor(clock: Clock, limit: RateLimit) {
    this.clock = clock;
    this.limit = limit;
    this.tokens = limit.burst;
    this.updatedAt = clock.now();
  }

  /** Takes one token. Returns false when there is none left. */
  take(): boolean {
    const now = this.clock.now();
    const refill = ((now - this.updatedAt) / 1000) * this.limit.perSecond;
    this.tokens = Math.min(this.limit.burst, this.tokens + Math.max(0, refill));
    this.updatedAt = now;
    if (this.tokens < 1) {
      return false;
    }
    this.tokens -= 1;
    return true;
  }
}
