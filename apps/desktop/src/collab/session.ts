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
// after it (`peer-gate.ts`), so a transport that reorders messages loses
// nothing. Presence is ephemeral (`presence.ts`): never in the document.

import { type Clock, systemClock } from "@/collab/clock";
import { CollabDocument } from "@/collab/document";
import { PeerGate } from "@/collab/peer-gate";
import {
  LocalPresence,
  type PresenceRecord,
  PresenceRoster,
  type RemotePeer,
} from "@/collab/presence";
import {
  type CollabMessage,
  CollabVersionError,
  checkHello,
  decodeMessage,
  encodeMessage,
  errorOfReject,
  helloMessage,
  type PeerIdentity,
  type PresenceState,
  rejectMessageFor,
  type SessionRole,
} from "@/collab/protocol";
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

export class CollabSession {
  readonly document: CollabDocument;
  readonly role: SessionRole;
  readonly user: PeerIdentity;
  private readonly transport: Transport;
  private readonly hostPeerId: string | null;
  private readonly listeners = new Set<SessionListener>();
  private readonly unsubscribers: (() => void)[] = [];

  private readonly gate = new PeerGate();
  /** Everyone this peer knows about, with their presence. */
  private readonly roster = new PresenceRoster();
  private readonly localPresence: LocalPresence;

  private currentStatus: SessionStatus = "connecting";
  private lastError: Error | null = null;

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
    this.localPresence = new LocalPresence(
      options.clock ?? systemClock,
      options.presenceIntervalMs ?? PRESENCE_INTERVAL_MS,
      () => this.flushPresence()
    );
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
    return this.roster.peers;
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
    this.localPresence.set(state);
  }

  /** Says goodbye to everyone and stops. The document stays usable. */
  close(): void {
    if (this.currentStatus === "closed") {
      return;
    }
    for (const peerId of this.gate.accepted) {
      this.send(peerId, { type: "bye", peerId: this.peerId });
    }
    this.localPresence.stop();
    for (const unsubscribe of this.unsubscribers.splice(0)) {
      unsubscribe();
    }
    this.gate.clear();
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
    this.send(
      peerId,
      helloMessage(this.role, this.user, this.document.version())
    );
  }

  /** Every local commit goes to the host, or (host) to every guest. */
  private broadcastLocal(bytes: Uint8Array): void {
    for (const peerId of this.gate.accepted) {
      this.send(peerId, { type: "update", origin: this.peerId, bytes });
    }
  }

  private flushPresence(): void {
    for (const peerId of this.gate.accepted) {
      this.sendOwnPresence(peerId);
    }
  }

  private sendOwnPresence(peerId: string): void {
    const own = this.localPresence.current(this.peerId, this.user);
    if (own) {
      this.sendPresence(peerId, own);
    }
  }

  private sendPresence(peerId: string, record: PresenceRecord): void {
    this.send(peerId, { type: "presence", ...record });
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
      this.gate.reconnected(peerId);
      if (this.role === "guest" && peerId === this.hostPeerId) {
        this.setStatus("connecting");
        this.sendHello(peerId);
      }
      return;
    }
    this.gate.drop(peerId);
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
    if (this.currentStatus === "closed" || this.gate.isRefused(from)) {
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
    if (!this.gate.hold(from, message)) {
      this.handle(from, message);
    }
  }

  private handleHello(from: string, hello: HelloMessage): void {
    const incompatible = checkHello(hello, this.role);
    if (incompatible) {
      this.reject(from, incompatible);
      return;
    }
    const held = this.gate.accept(from);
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
    for (const message of held) {
      this.handle(from, message);
    }
  }

  /** Host: tells a newcomer about everyone's presence. */
  private sendRosterTo(peerId: string): void {
    this.sendOwnPresence(peerId);
    for (const record of this.roster.records(peerId)) {
      this.sendPresence(peerId, record);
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
    for (const peerId of this.gate.accepted) {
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
    if (!this.roster.update({ ...message, peerId })) {
      return;
    }
    this.emitPeers();
    if (this.role === "host") {
      for (const other of this.gate.accepted) {
        if (other !== from) {
          this.send(other, { ...message, peerId });
        }
      }
    }
  }

  private handleBye(from: string, claimed: string): void {
    const peerId = this.role === "host" ? from : claimed;
    if (this.role === "host") {
      this.gate.drop(from);
      this.forgetPeer(peerId);
      return;
    }
    if (peerId === this.hostPeerId) {
      // The host left the session: keep editing offline.
      this.gate.drop(from);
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
    this.refuse(from, errorOfReject(message));
  }

  /** Refuses an incompatible peer and tells it why. */
  private reject(peerId: string, error: CollabVersionError): void {
    this.send(peerId, rejectMessageFor(error));
    this.refuse(peerId, error);
  }

  /** Ignores a peer of an incompatible version from now on. */
  private refuse(peerId: string, error: CollabVersionError): void {
    this.gate.refuse(peerId);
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
    this.roster.remember(peerId, user);
    this.emitPeers();
  }

  /** Host: drops a guest and tells the others. */
  private forgetPeer(peerId: string): void {
    const known = this.roster.delete(peerId);
    for (const other of this.gate.accepted) {
      this.send(other, { type: "bye", peerId });
    }
    if (known) {
      this.emitPeers();
    }
    if (this.gate.accepted.size === 0) {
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
