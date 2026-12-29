// In-memory network for tests: several peers in one process, with simulated
// latency, reordering (seeded jitter) and disconnects that lose the messages
// in flight. Delivery runs on a `Clock`, so with `ManualClock` a test decides
// exactly when messages arrive and every run is the same.

import type { Clock } from "@/collab/clock";
import type {
  PeerAccess,
  PeerConnectionEvent,
  Transport,
} from "@/collab/transport";

export interface InMemoryNetworkOptions {
  /** Base delay of every message (ms). Default 0. */
  latencyMs?: number;
  /**
   * Extra random delay of up to this many ms per message. Messages can then
   * overtake each other. Default 0 (in order).
   */
  jitterMs?: number;
  /** Seed of the jitter, so a reordering is reproducible. Default 1. */
  seed?: number;
}

type MessageHandler = (from: string, bytes: Uint8Array) => void;
type PeerHandler = (event: PeerConnectionEvent) => void;

interface Endpoint {
  messageHandlers: Set<MessageHandler>;
  peerHandlers: Set<PeerHandler>;
}

const LCG_MODULUS = 2_147_483_647; // 2^31 - 1
const LCG_MULTIPLIER = 48_271;

/** Small deterministic PRNG (Park-Miller), good enough for jitter. */
const createRandom = (seed: number): (() => number) => {
  let state = Math.abs(Math.floor(seed)) % LCG_MODULUS || 1;
  return () => {
    state = (state * LCG_MULTIPLIER) % LCG_MODULUS;
    return (state - 1) / (LCG_MODULUS - 1);
  };
};

const linkKey = (a: string, b: string): string =>
  a < b ? `${a}|${b}` : `${b}|${a}`;

export class InMemoryNetwork {
  private readonly clock: Clock;
  private readonly latencyMs: number;
  private readonly jitterMs: number;
  private readonly random: () => number;
  private readonly endpoints = new Map<string, Endpoint>();
  /** Connected links and their generation; a reconnect starts a new one. */
  private readonly links = new Map<string, number>();
  /** What each peer may do; editor unless a test says otherwise. */
  private readonly access = new Map<string, PeerAccess>();
  private generation = 0;
  /** Messages sent so far, delivered or not. */
  sentCount = 0;
  /** Messages lost because their link went down while they were in flight. */
  droppedCount = 0;

  constructor(clock: Clock, options: InMemoryNetworkOptions = {}) {
    this.clock = clock;
    this.latencyMs = Math.max(0, options.latencyMs ?? 0);
    this.jitterMs = Math.max(0, options.jitterMs ?? 0);
    this.random = createRandom(options.seed ?? 1);
  }

  /** Sets what a peer may do, as its invite would. Before it connects. */
  setAccess(peerId: string, access: PeerAccess): void {
    this.access.set(peerId, access);
  }

  /** Creates the transport of a new peer. Peer ids must be unique. */
  createTransport(peerId: string): Transport {
    if (this.endpoints.has(peerId)) {
      throw new Error(`Peer ${peerId} already exists`);
    }
    const endpoint: Endpoint = {
      messageHandlers: new Set(),
      peerHandlers: new Set(),
    };
    this.endpoints.set(peerId, endpoint);
    return {
      localPeerId: peerId,
      peers: () => this.peersOf(peerId),
      accessOf: (id) => this.access.get(id) ?? "editor",
      send: (to, bytes) => this.send(peerId, to, bytes),
      onMessage: (handler) => {
        endpoint.messageHandlers.add(handler);
        return () => endpoint.messageHandlers.delete(handler);
      },
      onPeer: (handler) => {
        endpoint.peerHandlers.add(handler);
        return () => endpoint.peerHandlers.delete(handler);
      },
    };
  }

  /** Connects two peers; both get a `connected` event. */
  connect(a: string, b: string): void {
    const key = linkKey(a, b);
    if (a === b || this.links.has(key)) {
      return;
    }
    this.generation += 1;
    this.links.set(key, this.generation);
    this.emitPeer(a, { type: "connected", peerId: b });
    this.emitPeer(b, { type: "connected", peerId: a });
  }

  /** Cuts a link. Messages in flight on it are lost. */
  disconnect(a: string, b: string): void {
    if (!this.links.delete(linkKey(a, b))) {
      return;
    }
    this.emitPeer(a, { type: "disconnected", peerId: b });
    this.emitPeer(b, { type: "disconnected", peerId: a });
  }

  /** Cuts every link of a peer (it goes offline). */
  isolate(peerId: string): void {
    for (const other of this.peersOf(peerId)) {
      this.disconnect(peerId, other);
    }
  }

  isConnected(a: string, b: string): boolean {
    return this.links.has(linkKey(a, b));
  }

  private peersOf(peerId: string): string[] {
    const result: string[] = [];
    for (const other of this.endpoints.keys()) {
      if (other !== peerId && this.links.has(linkKey(peerId, other))) {
        result.push(other);
      }
    }
    return result;
  }

  private send(from: string, to: string, bytes: Uint8Array): void {
    const generation = this.links.get(linkKey(from, to));
    if (generation === undefined) {
      return;
    }
    this.sentCount += 1;
    // Copy: the sender may reuse its buffer, a real network would not see it.
    const copy = bytes.slice();
    const delay = this.latencyMs + Math.floor(this.random() * this.jitterMs);
    this.clock.setTimeout(() => {
      if (this.links.get(linkKey(from, to)) !== generation) {
        this.droppedCount += 1;
        return;
      }
      const endpoint = this.endpoints.get(to);
      for (const handler of endpoint?.messageHandlers ?? []) {
        handler(from, copy);
      }
    }, delay);
  }

  private emitPeer(peerId: string, event: PeerConnectionEvent): void {
    const endpoint = this.endpoints.get(peerId);
    for (const handler of endpoint?.peerHandlers ?? []) {
      handler(event);
    }
  }
}
