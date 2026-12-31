// The seat of a guest whose invite allows editing. The guest comes in to
// watch; this asks for the seat and says why they still watch without one.
// Whether they may edit is only ever the host's word (the `access` event of
// the transport), never the gateway's answer.

import { systemClock, type TimerHandle } from "@/collab/clock";
import {
  SeatKeeper,
  type SeatKeeperOptions,
  type SeatProblem,
} from "@/collab/gateway";
import type { WatchReason } from "@/studio/lib/collab-session-text";

/** How long the host may take to accept a seat the gateway just gave. */
export const CONFIRM_SEAT_MS = 15_000;

export interface GuestSeatOptions {
  seat: Omit<SeatKeeperOptions, "hosting" | "onAnswer">;
  /** Why the guest watches; null when they may edit. */
  show: (watching: WatchReason | "checking" | null) => void;
  /** They lost the right to edit, or got it (null) after they read why not. */
  tell: (lost: WatchReason | null) => void;
}

export class GuestSeat {
  private readonly options: GuestSeatOptions;
  private readonly keeper: SeatKeeper;
  private seatNeeded = false;
  private problem: SeatProblem | null = null;
  /** They lost the right to edit and do not know why yet. */
  private untold = false;
  /** They were given a reason, so good news is news. */
  private explained = false;
  private confirming: TimerHandle | null = null;

  constructor(options: GuestSeatOptions) {
    this.options = options;
    this.keeper = new SeatKeeper({
      ...options.seat,
      hosting: false,
      onAnswer: (problem) => this.answered(problem),
    });
  }

  /** The guest is in. Watching with an invite to watch needs no seat. */
  joined(seatNeeded: boolean): void {
    this.seatNeeded = seatNeeded;
    if (seatNeeded) {
      this.check().catch(() => undefined);
    }
  }

  /** The host lets the guest edit now, or not any more. */
  changed(seatNeeded: boolean): void {
    this.stopConfirming();
    this.seatNeeded = seatNeeded;
    if (!seatNeeded) {
      this.untold = false;
      this.options.show(null);
      if (this.explained) {
        this.explained = false;
        this.options.tell(null);
      }
      return;
    }
    this.untold = true;
    if (this.problem) {
      // Known since the last try to renew the seat.
      this.explain(this.problem);
    } else {
      this.check().catch(() => undefined);
    }
  }

  /** Asks for the seat now. */
  async check(): Promise<void> {
    this.stopConfirming();
    this.options.show("checking");
    await this.keeper.ask();
  }

  stop(): void {
    this.stopConfirming();
    this.keeper.stop();
  }

  private answered(problem: SeatProblem | null): void {
    this.problem = problem;
    if (!this.seatNeeded) {
      // Still editing: the seat from before counts until it ends.
      return;
    }
    if (problem) {
      this.explain(problem);
      return;
    }
    this.stopConfirming();
    const clock = this.options.seat.clock ?? systemClock;
    this.confirming = clock.setTimeout(() => {
      this.confirming = null;
      this.explain("notConfirmed");
    }, CONFIRM_SEAT_MS);
  }

  private explain(reason: WatchReason): void {
    this.explained = true;
    this.options.show(reason);
    if (this.untold) {
      this.untold = false;
      this.options.tell(reason);
    }
  }

  private stopConfirming(): void {
    if (this.confirming !== null) {
      const clock = this.options.seat.clock ?? systemClock;
      clock.clearTimeout(this.confirming);
      this.confirming = null;
    }
  }
}
