// Which peers a session talks to: those whose hello was accepted. Messages
// from a peer that arrive before its hello are held and handed back when it
// is accepted (a transport may reorder them); a peer of an incompatible
// version is ignored until it connects again.
//
// The gate also counts: presence and messages that make this app export the
// document have a rate limit per peer, and only a few messages are held.

import type { Clock } from "@/collab/clock";
import {
  MAX_FRAME_BYTES,
  MAX_HELD_MESSAGES,
  PRESENCE_RATE,
  RateLimiter,
  SYNC_RATE,
} from "@/collab/limits";
import type { CollabMessage, CollabMessageType } from "@/collab/protocol";

interface HeldMessages {
  messages: CollabMessage[];
  bytes: number;
  /** A message did not fit and is gone. */
  lost: boolean;
}

interface PeerRates {
  presence: RateLimiter;
  sync: RateLimiter;
  /** Requests this app makes to the peer. */
  asks: RateLimiter;
}

/** Updates have no count here: the transport limits their bytes. */
const RATE_OF_TYPE: Partial<Record<CollabMessageType, keyof PeerRates>> = {
  presence: "presence",
  hello: "sync",
  reject: "sync",
  "snapshot-request": "sync",
};

/** What a peer sent before its hello. */
export interface AcceptedPeer {
  held: CollabMessage[];
  /** More came than is held: ask the peer for what is missing. */
  lost: boolean;
}

const sizeOf = (message: CollabMessage): number =>
  message.type === "update" || message.type === "snapshot"
    ? message.bytes.length
    : 0;

export class PeerGate {
  private readonly clock: Clock;
  /** Host: the guests; guest: the host. */
  private readonly acceptedPeers = new Set<string>();
  private readonly refused = new Set<string>();
  private readonly held = new Map<string, HeldMessages>();
  private readonly rates = new Map<string, PeerRates>();

  constructor(clock: Clock) {
    this.clock = clock;
  }

  get accepted(): ReadonlySet<string> {
    return this.acceptedPeers;
  }

  isAccepted(peerId: string): boolean {
    return this.acceptedPeers.has(peerId);
  }

  isRefused(peerId: string): boolean {
    return this.refused.has(peerId);
  }

  /** False when the peer sends this kind of message too often: ignore it. */
  allows(peerId: string, type: CollabMessageType): boolean {
    const kind = RATE_OF_TYPE[type];
    if (!kind) {
      return true;
    }
    return this.ratesOf(peerId)[kind].take();
  }

  /**
   * Whether to ask this peer for the document again. Bounded, so a peer that
   * answers every request with damaged bytes does not keep both apps busy.
   */
  mayAsk(peerId: string): boolean {
    return this.ratesOf(peerId).asks.take();
  }

  private ratesOf(peerId: string): PeerRates {
    // Kept when the peer drops: a new connection is not a new allowance.
    const rates = this.rates.get(peerId) ?? {
      presence: new RateLimiter(this.clock, PRESENCE_RATE),
      sync: new RateLimiter(this.clock, SYNC_RATE),
      asks: new RateLimiter(this.clock, SYNC_RATE),
    };
    this.rates.set(peerId, rates);
    return rates;
  }

  /** Holds a message of a peer not accepted yet. Returns false if accepted. */
  hold(peerId: string, message: CollabMessage): boolean {
    if (this.acceptedPeers.has(peerId)) {
      return false;
    }
    const held = this.held.get(peerId) ?? {
      messages: [],
      bytes: 0,
      lost: false,
    };
    this.held.set(peerId, held);
    const bytes = held.bytes + sizeOf(message);
    if (held.messages.length >= MAX_HELD_MESSAGES || bytes > MAX_FRAME_BYTES) {
      held.lost = true;
      return true;
    }
    held.messages.push(message);
    held.bytes = bytes;
    return true;
  }

  /**
   * Accepts a peer. Returns the messages it sent before its first hello (to
   * handle now), or none when it was accepted already.
   */
  accept(peerId: string): AcceptedPeer {
    if (this.acceptedPeers.has(peerId)) {
      return { held: [], lost: false };
    }
    this.acceptedPeers.add(peerId);
    const held = this.held.get(peerId);
    this.held.delete(peerId);
    return { held: held?.messages ?? [], lost: held?.lost ?? false };
  }

  /** The peer left or disconnected. */
  drop(peerId: string): void {
    this.acceptedPeers.delete(peerId);
    this.held.delete(peerId);
  }

  /** An incompatible peer: ignored from now on. */
  refuse(peerId: string): void {
    this.drop(peerId);
    this.refused.add(peerId);
  }

  /** A new connection is a new chance: an updated app may be compatible. */
  reconnected(peerId: string): void {
    this.refused.delete(peerId);
  }

  clear(): void {
    this.acceptedPeers.clear();
    this.held.clear();
    this.rates.clear();
  }
}
