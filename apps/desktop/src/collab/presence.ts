// Presence of a collaboration session: who is here and what they look at.
// Ephemeral: it lives in these objects only, never in the shared document,
// so it never reaches project.json.

import type { Clock, TimerHandle } from "@/collab/clock";
import type { PeerIdentity, PresenceState } from "@/collab/protocol";

export interface RemotePeer {
  peerId: string;
  user: PeerIdentity;
  /** Null until the peer sends its first presence. */
  presence: PresenceState | null;
}

/** A presence message's content, without the message type. */
export interface PresenceRecord {
  peerId: string;
  user: PeerIdentity;
  seq: number;
  state: PresenceState;
}

interface RosterEntry {
  user: PeerIdentity | null;
  presence: PresenceState | null;
  seq: number;
}

/** The other peers this one knows about, with their latest presence. */
export class PresenceRoster {
  private readonly entries = new Map<string, RosterEntry>();

  /** Everyone with a known identity, sorted by peer id. */
  get peers(): RemotePeer[] {
    const result: RemotePeer[] = [];
    for (const [peerId, entry] of this.entries) {
      if (entry.user) {
        result.push({ peerId, user: entry.user, presence: entry.presence });
      }
    }
    return result.sort((a, b) => (a.peerId < b.peerId ? -1 : 1));
  }

  /** Records a peer's identity (from its hello); keeps its presence. */
  remember(peerId: string, user: PeerIdentity): void {
    const entry = this.entries.get(peerId);
    if (entry) {
      entry.user = user;
    } else {
      this.entries.set(peerId, { user, presence: null, seq: 0 });
    }
  }

  /**
   * Takes a presence update. Returns false for one older than what is
   * already known (the transport may reorder messages).
   */
  update(record: PresenceRecord): boolean {
    const entry = this.entries.get(record.peerId) ?? {
      user: null,
      presence: null,
      seq: 0,
    };
    if (record.seq <= entry.seq) {
      return false;
    }
    entry.user = record.user;
    entry.presence = record.state;
    entry.seq = record.seq;
    this.entries.set(record.peerId, entry);
    return true;
  }

  /** Returns true when the peer was known. */
  delete(peerId: string): boolean {
    return this.entries.delete(peerId);
  }

  clear(): void {
    this.entries.clear();
  }

  /** The latest presence of everyone but `exceptPeerId`, to brief a newcomer. */
  records(exceptPeerId: string): PresenceRecord[] {
    const result: PresenceRecord[] = [];
    for (const [peerId, entry] of this.entries) {
      if (peerId !== exceptPeerId && entry.user && entry.presence) {
        result.push({
          peerId,
          user: entry.user,
          seq: entry.seq,
          state: entry.presence,
        });
      }
    }
    return result;
  }
}

/**
 * This user's own presence, throttled: `set` may be called on every frame;
 * `flush` runs at most once per interval and always with the latest state.
 */
export class LocalPresence {
  private readonly clock: Clock;
  private readonly intervalMs: number;
  /** Sends the current presence to everyone. */
  private readonly flush: () => void;
  private state: PresenceState | null = null;
  private seq = 0;
  private lastSentAt = Number.NEGATIVE_INFINITY;
  private timer: TimerHandle | null = null;

  constructor(clock: Clock, intervalMs: number, flush: () => void) {
    this.clock = clock;
    this.intervalMs = intervalMs;
    this.flush = flush;
  }

  /** The presence to send, or null before the first `set`. */
  current(peerId: string, user: PeerIdentity): PresenceRecord | null {
    return this.state
      ? { peerId, user, seq: this.seq, state: this.state }
      : null;
  }

  set(state: PresenceState): void {
    this.state = state;
    this.seq += 1;
    if (this.timer !== null) {
      return;
    }
    const wait = this.lastSentAt + this.intervalMs - this.clock.now();
    if (wait <= 0) {
      this.send();
      return;
    }
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      this.send();
    }, wait);
  }

  /** Stops a pending send. */
  stop(): void {
    if (this.timer !== null) {
      this.clock.clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private send(): void {
    if (!this.state) {
      return;
    }
    this.lastSentAt = this.clock.now();
    this.flush();
  }
}
