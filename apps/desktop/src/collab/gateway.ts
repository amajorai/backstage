// The seat of this app in a Team plan. Hosting a session and editing in one
// need a seat, watching does not.
//
// Rust talks to the gateway (`src-tauri/src/collab/gateway.rs`) and holds the
// seat itself: the page only says when to ask, hears what came of it and asks
// again before the seat ends. Nothing here runs without the feature switch,
// so without it no request leaves the app.

import { type Clock, systemClock, type TimerHandle } from "@/collab/clock";
import type { CollabCalls } from "@/collab/iroh-transport";
import { logger } from "@/lib/logger";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** How long before its end a seat is renewed. */
export const RENEW_BEFORE_MS = 120 * MINUTE_MS;
/** How long until the next try when the gateway did not answer. */
export const RETRY_MS = 5 * MINUTE_MS;
/** How long a license counts as Team without an answer of the gateway. */
export const TEAM_MEMORY_MS = 30 * DAY_MS;

const TEAM_KEY = "backstage-collab-team";

/** The license of this computer. */
export interface License {
  licenseKey: string;
  activationId: string;
}

/** Why this app has no seat. The first three are answers of the gateway. */
export type SeatProblem =
  | "noTeamPlan"
  | "seatRemoved"
  | "planEnded"
  | "noLicense"
  | "unreachable";

/** What `collab_seat` answers (`SeatAnswer` in Rust). */
export type SeatAnswer =
  /** `expiresAt`: ISO 8601. */
  | { outcome: "granted"; expiresAt: string }
  | { outcome: "refused"; reason: "noTeamPlan" | "seatRemoved" | "planEnded" }
  | { outcome: "unreachable" };

/** Remembers which activation had a Team seat, and when. */
export interface TeamMemory {
  remember: (activationId: string, now: number) => void;
  forget: () => void;
  /** Whether this activation had a seat in the last 30 days. */
  isRecent: (activationId: string, now: number) => boolean;
}

export const createTeamMemory = (
  storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem">
): TeamMemory => ({
  remember: (activationId, now) => {
    try {
      storage().setItem(TEAM_KEY, JSON.stringify({ activationId, at: now }));
    } catch {
      // Only for the time without the gateway: it is noted at the next seat.
    }
  },
  forget: () => {
    try {
      storage().removeItem(TEAM_KEY);
    } catch {
      // Without storage nothing was remembered.
    }
  },
  isRecent: (activationId, now) => {
    try {
      const seen = JSON.parse(storage().getItem(TEAM_KEY) ?? "null") as {
        activationId?: unknown;
        at?: unknown;
      } | null;
      return (
        seen?.activationId === activationId &&
        typeof seen.at === "number" &&
        seen.at <= now &&
        now - seen.at < TEAM_MEMORY_MS
      );
    } catch {
      return false;
    }
  },
});

export interface SeatKeeperOptions {
  calls: Pick<CollabCalls, "invoke">;
  /** For the session this app hosts, or for this app as a guest. */
  hosting: boolean;
  license: () => License | null;
  memory: TeamMemory;
  /** After every answer: why there is no seat, or null when there is one. */
  onAnswer?: (problem: SeatProblem | null) => void;
  clock?: Clock;
}

/** Gets a seat and keeps it until `stop`. */
export class SeatKeeper {
  private readonly options: SeatKeeperOptions;
  private readonly clock: Clock;
  private timer: TimerHandle | null = null;
  /** When the seat ends; 0 without one. */
  private endsAt = 0;
  /** Counts questions: only the answer to the last one counts. */
  private question = 0;

  constructor(options: SeatKeeperOptions) {
    this.options = options;
    this.clock = options.clock ?? systemClock;
  }

  /** Asks now. Resolves with why there is no seat, or null. */
  async ask(): Promise<SeatProblem | null> {
    this.stop();
    const mine = this.question;
    const license = this.options.license();
    const answer = license ? await this.request(license) : null;
    if (mine !== this.question) {
      return null;
    }
    const problem =
      license && answer ? this.take(license, answer) : "noLicense";
    this.options.onAnswer?.(problem);
    return problem;
  }

  /** Asks no more. A seat that is there stays until it ends. */
  stop(): void {
    this.question += 1;
    if (this.timer !== null) {
      this.clock.clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async request(license: License): Promise<SeatAnswer> {
    try {
      return await this.options.calls.invoke<SeatAnswer>("collab_seat", {
        hosting: this.options.hosting,
        licenseKey: license.licenseKey,
        activationId: license.activationId,
      });
    } catch (error) {
      logger.warn({ err: error }, "[Collab] Asking for a seat failed");
      return { outcome: "unreachable" };
    }
  }

  private take(license: License, answer: SeatAnswer): SeatProblem | null {
    const { memory } = this.options;
    const now = this.clock.now();
    if (answer.outcome === "granted") {
      const endsAt = Date.parse(answer.expiresAt);
      this.endsAt = Number.isNaN(endsAt) ? now + RENEW_BEFORE_MS : endsAt;
      memory.remember(license.activationId, now);
      this.askIn(Math.max(this.endsAt - now - RENEW_BEFORE_MS, RETRY_MS));
      return null;
    }
    if (answer.outcome === "refused") {
      this.endsAt = 0;
      memory.forget();
      return answer.reason;
    }
    this.askIn(RETRY_MS);
    // The seat from before still runs: nothing to tell yet.
    return this.endsAt > now ? null : "unreachable";
  }

  private askIn(delayMs: number): void {
    this.timer = this.clock.setTimeout(() => {
      this.ask().catch(() => undefined);
    }, delayMs);
  }
}
