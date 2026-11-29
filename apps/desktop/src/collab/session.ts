// A collaboration session over any `Transport`. Star topology: guests talk
// to the host only; the host relays updates and presence between guests.
//
// Handshake: a guest sends `hello` (with its version vector) whenever it is
// connected to the host. The host checks the versions, answers with its own
// `hello`, and sends what the guest is missing (a full snapshot for an empty
// guest). The guest then sends what the host is missing. The same exchange
// after a disconnect merges everything either side did offline.
//
// Messages that arrive from a peer before its `hello` are held and handled
// after it, so a transport that reorders messages loses nothing. Presence is
// ephemeral: it lives in this object only, never in the document.

import { type Clock, systemClock, type TimerHandle } from "@/collab/clock";
import { CollabDocument } from "@/collab/document";
import {
  COLLAB_PROTOCOL_VERSION,
  type CollabMessage,
  CollabVersionError,
  checkHello,
  decodeMessage,
  encodeMessage,
  type PeerIdentity,
  type PresenceState,
  type SessionRole,
} from "@/collab/protocol";
import { COLLAB_DOC_SCHEMA_VERSION } from "@/collab/schema";
import type { PeerConnectionEvent, Transport } from "@/collab/transport";

/** Presence is sent at most this often (about 15 per second). */
export const PRESENCE_INTERVAL_MS = Math.round(1000 / 15);

export type SessionStatus =
  /** Waiting for the host (guest) or for guests (host). */
  | "connecting"
  /** Handshake done: edits flow live. */
  | "connected"
  /** The host went away. Editing goes on locally and merges on return. */
  | "offline"
  /** The other side runs an incompatible version. See `error`. */
  | "rejected"
  | "closed";

export interface RemotePeer {
  peerId: string;
  user: PeerIdentity;
  /** Null until the peer sends its first presence. */
  presence: PresenceState | null;
}

export interface CollabSessionOptions {
  document: CollabDocument;
  transport: Transport;
  role: SessionRole;
  user: PeerIdentity;
  /** Guests: the host's peer id (from the invite ticket). */
  hostPeerId?: string;
  clock?: Clock;
  presenceIntervalMs?: number;
}

type SessionEvent =
  | { type: "status"; status: SessionStatus }
  | { type: "peers"; peers: RemotePeer[] }
  | { type: "error"; error: Error; peerId: string | null };

type SessionListener = (event: SessionEvent) => void;

type HelloMessage = Extract<CollabMessage, { type: "hello" }>;

interface PeerRecord {
  user: PeerIdentity | null;
  presence: PresenceState | null;
  presenceSeq: number;
}

export class CollabSession {
  readonly document: CollabDocument;
  readonly role: SessionRole;
  readonly user: PeerIdentity;
  private readonly transport: Transport;
  private readonly hostPeerId: string | null;
  private readonly clock: Clock;
  private readonly presenceIntervalMs: number;
  private readonly listeners = new Set<SessionListener>();
  private readonly unsubscribers: (() => void)[] = [];

  /** Peers whose hello was accepted (host: guests; guest: the host). */
  private readonly accepted = new Set<string>();
  /** Peers rejected for an incompatible version; ignored from then on. */
  private readonly rejected = new Set<string>();
  /** Messages that came before the sender's hello. */
  private readonly early = new Map<string, CollabMessage[]>();
  /** Everyone this peer knows about, with their presence. */
  private readonly roster = new Map<string, PeerRecord>();

  private currentStatus: SessionStatus = "connecting";
  private lastError: Error | null = null;
  private localPresence: PresenceState | null = null;
  private presenceSeq = 0;
  private lastPresenceSentAt = Number.NEGATIVE_INFINITY;
  private presenceTimer: TimerHandle | null = null;

  constructor(options: CollabSessionOptions) {
    if (options.role === "guest" && !options.hostPeerId) {
      throw new Error("A guest session needs the host's peer id");
    }
    this.document = options.document;
    this.transport = options.transport;
    this.role = options.role;
    this.user = options.user;
    this.hostPeerId =
      options.role === "guest" ? (options.hostPeerId ?? null) : null;
    this.clock = options.clock ?? systemClock;
    this.presenceIntervalMs =
      options.presenceIntervalMs ?? PRESENCE_INTERVAL_MS;
  }

  get peerId(): string {
    return this.transport.localPeerId;
  }

  get status(): SessionStatus {
    return this.currentStatus;
  }

  /** Why the session was rejected, or the last protocol error. */
  get error(): Error | null {
    return this.lastError;
  }

  /** The other people in the session, with their presence. */
  get peers(): RemotePeer[] {
    const result: RemotePeer[] = [];
    for (const [peerId, record] of this.roster) {
      if (record.user) {
        result.push({ peerId, user: record.user, presence: record.presence });
      }
    }
    return result.sort((a, b) => (a.peerId < b.peerId ? -1 : 1));
  }

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Starts listening, and (guest) says hello if the host is reachable. */
  start(): void {
    this.unsubscribers.push(
      this.transport.onMessage((from, bytes) => this.receive(from, bytes)),
      this.transport.onPeer((event) => this.handlePeerEvent(event)),
      this.document.onLocalUpdate((bytes) => this.broadcastLocal(bytes)),
      this.document.onImport((applied, source) =>
        this.relayApplied(applied, source)
      )
    );
    if (this.role === "guest" && this.hostPeerId) {
      if (this.transport.peers().includes(this.hostPeerId)) {
        this.sendHello(this.hostPeerId);
      } else {
        this.setStatus("offline");
      }
    }
  }

  /**
   * Updates what this user is looking at. Sent at most every
   * `presenceIntervalMs`; the latest state always goes out.
   */
  setPresence(state: PresenceState): void {
    this.localPresence = state;
    this.presenceSeq += 1;
    if (this.presenceTimer !== null) {
      return;
    }
    const wait =
      this.lastPresenceSentAt + this.presenceIntervalMs - this.clock.now();
    if (wait <= 0) {
      this.flushPresence();
      return;
    }
    this.presenceTimer = this.clock.setTimeout(() => {
      this.presenceTimer = null;
      this.flushPresence();
    }, wait);
  }

  /** Says goodbye to everyone and stops. The document stays usable. */
  close(): void {
    if (this.currentStatus === "closed") {
      return;
    }
    for (const peerId of this.accepted) {
      this.send(peerId, { type: "bye", peerId: this.peerId });
    }
    if (this.presenceTimer !== null) {
      this.clock.clearTimeout(this.presenceTimer);
      this.presenceTimer = null;
    }
    for (const unsubscribe of this.unsubscribers.splice(0)) {
      unsubscribe();
    }
    this.accepted.clear();
    this.roster.clear();
    this.setStatus("closed");
  }

  // -------------------------------------------------------------------------
  // Sending
  // -------------------------------------------------------------------------

  private send(peerId: string, message: CollabMessage): void {
    this.transport.send(peerId, encodeMessage(message));
  }

  private sendHello(peerId: string): void {
    this.send(peerId, {
      type: "hello",
      protocol: COLLAB_PROTOCOL_VERSION,
      docSchema: COLLAB_DOC_SCHEMA_VERSION,
      role: this.role,
      user: this.user,
      version: this.document.version(),
    });
  }

  /** Every local commit goes to the host, or (host) to every guest. */
  private broadcastLocal(bytes: Uint8Array): void {
    for (const peerId of this.accepted) {
      this.send(peerId, { type: "update", origin: this.peerId, bytes });
    }
  }

  private flushPresence(): void {
    if (!this.localPresence) {
      return;
    }
    this.lastPresenceSentAt = this.clock.now();
    for (const peerId of this.accepted) {
      this.sendOwnPresence(peerId);
    }
  }

  private sendOwnPresence(peerId: string): void {
    if (!this.localPresence) {
      return;
    }
    this.send(peerId, {
      type: "presence",
      peerId: this.peerId,
      user: this.user,
      seq: this.presenceSeq,
      state: this.localPresence,
    });
  }

  // -------------------------------------------------------------------------
  // Receiving
  // -------------------------------------------------------------------------

  private handlePeerEvent(event: PeerConnectionEvent): void {
    if (this.currentStatus === "closed") {
      return;
    }
    const { peerId } = event;
    if (event.type === "connected") {
      // A new connection is a new chance: an updated app may be compatible.
      this.rejected.delete(peerId);
      if (this.role === "guest" && peerId === this.hostPeerId) {
        this.setStatus("connecting");
        this.sendHello(peerId);
      }
      return;
    }
    this.accepted.delete(peerId);
    this.early.delete(peerId);
    if (this.role === "host") {
      this.forgetPeer(peerId);
      return;
    }
    if (peerId === this.hostPeerId) {
      // Presence of the others is stale without the host to relay it.
      this.roster.clear();
      this.emit({ type: "peers", peers: [] });
      if (this.currentStatus !== "rejected") {
        this.setStatus("offline");
      }
    }
  }

  private receive(from: string, bytes: Uint8Array): void {
    if (this.currentStatus === "closed" || this.rejected.has(from)) {
      return;
    }
    if (this.role === "guest" && from !== this.hostPeerId) {
      return;
    }
    let message: CollabMessage;
    try {
      message = decodeMessage(bytes);
    } catch (error) {
      if (error instanceof CollabVersionError) {
        this.reject(from, error);
      } else {
        this.reportError(error, from);
      }
      return;
    }
    if (message.type === "hello") {
      this.handleHello(from, message);
      return;
    }
    if (message.type === "reject") {
      this.handleReject(from, message);
      return;
    }
    if (!this.accepted.has(from)) {
      const held = this.early.get(from) ?? [];
      held.push(message);
      this.early.set(from, held);
      return;
    }
    this.handle(from, message);
  }

  private handleHello(from: string, hello: HelloMessage): void {
    const incompatible = checkHello(hello, this.role);
    if (incompatible) {
      this.reject(from, incompatible);
      return;
    }
    const firstHello = !this.accepted.has(from);
    this.accepted.add(from);
    this.rememberPeer(from, hello.user);
    if (this.role === "host") {
      // Answer, then send what the guest lacks: a snapshot for a newcomer.
      this.sendHello(from);
      if (CollabDocument.isEmptyVersion(hello.version)) {
        this.send(from, {
          type: "snapshot",
          bytes: this.document.exportSince(null),
        });
      } else {
        this.send(from, {
          type: "update",
          origin: this.peerId,
          bytes: this.document.exportSince(hello.version),
        });
      }
      this.sendRosterTo(from);
      this.setStatus("connected");
    } else {
      // Send what the host lacks (edits made while offline).
      if (this.document.hasContent) {
        this.send(from, {
          type: "update",
          origin: this.peerId,
          bytes: this.document.exportSince(hello.version),
        });
      }
      this.sendOwnPresence(from);
      this.setStatus("connected");
    }
    if (firstHello) {
      const held = this.early.get(from) ?? [];
      this.early.delete(from);
      for (const message of held) {
        this.handle(from, message);
      }
    }
  }

  /** Host: tells a newcomer about everyone's presence. */
  private sendRosterTo(peerId: string): void {
    this.sendOwnPresence(peerId);
    for (const [otherId, record] of this.roster) {
      if (otherId === peerId || !record.user || !record.presence) {
        continue;
      }
      this.send(peerId, {
        type: "presence",
        peerId: otherId,
        user: record.user,
        seq: record.presenceSeq,
        state: record.presence,
      });
    }
  }

  private handle(from: string, message: CollabMessage): void {
    switch (message.type) {
      case "update":
      case "snapshot":
        this.importFrom(from, message.bytes);
        return;
      case "snapshot-request":
        this.send(from, {
          type: "snapshot",
          bytes: this.document.exportSince(message.version),
        });
        return;
      case "presence":
        this.handlePresence(from, message);
        return;
      case "bye":
        this.handleBye(from, message.peerId);
        return;
      default:
        return;
    }
  }

  private importFrom(from: string, bytes: Uint8Array): void {
    try {
      this.document.import(bytes, from);
    } catch (error) {
      this.reportError(error, from);
      // Ask for everything again rather than stay behind.
      this.send(from, {
        type: "snapshot-request",
        version: this.document.version(),
      });
    }
  }

  /**
   * Host: passes on what an import applied, not the bytes as received. An
   * update that overtook its predecessor waits inside Loro and is not in
   * the version a newcomer syncs from; relaying it only once it is applied
   * means no guest can miss it. The sender already has all of it: anything
   * waiting for its update was its own earlier change.
   */
  private relayApplied(applied: Uint8Array, source: string | null): void {
    if (this.role !== "host") {
      return;
    }
    for (const peerId of this.accepted) {
      if (peerId !== source) {
        this.send(peerId, {
          type: "update",
          origin: source ?? this.peerId,
          bytes: applied,
        });
      }
    }
  }

  private handlePresence(
    from: string,
    message: Extract<CollabMessage, { type: "presence" }>
  ): void {
    // A guest speaks only for itself; only the host relays others.
    const peerId = this.role === "host" ? from : message.peerId;
    if (peerId === this.peerId) {
      return;
    }
    const record = this.roster.get(peerId) ?? {
      user: null,
      presence: null,
      presenceSeq: 0,
    };
    if (message.seq <= record.presenceSeq) {
      return;
    }
    record.user = message.user;
    record.presence = message.state;
    record.presenceSeq = message.seq;
    this.roster.set(peerId, record);
    this.emitPeers();
    if (this.role === "host") {
      for (const other of this.accepted) {
        if (other !== from) {
          this.send(other, { ...message, peerId });
        }
      }
    }
  }

  private handleBye(from: string, claimed: string): void {
    const peerId = this.role === "host" ? from : claimed;
    if (this.role === "host") {
      this.accepted.delete(from);
      this.forgetPeer(peerId);
      return;
    }
    if (peerId === this.hostPeerId) {
      // The host left the session: keep editing offline.
      this.accepted.delete(from);
      this.roster.clear();
      this.emitPeers();
      this.setStatus("offline");
      return;
    }
    if (this.roster.delete(peerId)) {
      this.emitPeers();
    }
  }

  private handleReject(
    from: string,
    message: Extract<CollabMessage, { type: "reject" }>
  ): void {
    const remote =
      message.code === "schema" ? message.docSchema : message.protocol;
    const local =
      message.code === "schema"
        ? COLLAB_DOC_SCHEMA_VERSION
        : COLLAB_PROTOCOL_VERSION;
    const error = new CollabVersionError(message.code, local, remote);
    this.rejected.add(from);
    this.accepted.delete(from);
    this.lastError = error;
    this.emit({ type: "error", error, peerId: from });
    if (this.role === "guest") {
      this.setStatus("rejected");
    }
  }

  /** Refuses an incompatible peer and tells it why (it reads any version). */
  private reject(peerId: string, error: CollabVersionError): void {
    this.rejected.add(peerId);
    this.accepted.delete(peerId);
    this.early.delete(peerId);
    this.send(peerId, {
      type: "reject",
      code: error.code,
      reason: error.message,
      protocol: COLLAB_PROTOCOL_VERSION,
      docSchema: COLLAB_DOC_SCHEMA_VERSION,
    });
    this.lastError = error;
    this.emit({ type: "error", error, peerId });
    if (this.role === "guest") {
      this.setStatus("rejected");
    }
  }

  // -------------------------------------------------------------------------
  // Roster
  // -------------------------------------------------------------------------

  private rememberPeer(peerId: string, user: PeerIdentity): void {
    const record = this.roster.get(peerId);
    if (record) {
      record.user = user;
    } else {
      this.roster.set(peerId, { user, presence: null, presenceSeq: 0 });
    }
    this.emitPeers();
  }

  /** Host: drops a guest and tells the others. */
  private forgetPeer(peerId: string): void {
    const known = this.roster.delete(peerId);
    for (const other of this.accepted) {
      this.send(other, { type: "bye", peerId });
    }
    if (known) {
      this.emitPeers();
    }
    if (this.accepted.size === 0) {
      this.setStatus("connecting");
    }
  }

  private emitPeers(): void {
    this.emit({ type: "peers", peers: this.peers });
  }

  private setStatus(status: SessionStatus): void {
    if (status === this.currentStatus) {
      return;
    }
    this.currentStatus = status;
    this.emit({ type: "status", status });
  }

  private reportError(error: unknown, peerId: string): void {
    const wrapped = error instanceof Error ? error : new Error(String(error));
    this.lastError = wrapped;
    this.emit({ type: "error", error: wrapped, peerId });
  }

  private emit(event: SessionEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
