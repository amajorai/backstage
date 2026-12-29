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
//
// The host decides what a guest may do (`Transport.accessOf`, from the invite
// the guest used). Changes from a viewer or commenter are dropped here: they
// are not imported and not passed on, whatever the guest's app does.

import { ChangeOwners } from "@/collab/change-owners";
import { systemClock } from "@/collab/clock";
import { CollabDocument, ForgedChangesError } from "@/collab/document";
import { PeerGate } from "@/collab/peer-gate";
import {
  LocalPresence,
  type PresenceRecord,
  PresenceRoster,
  type RemotePeer,
} from "@/collab/presence";
import {
  type CollabMessage,
  CollabProtocolError,
  CollabVersionError,
  checkHello,
  decodeMessage,
  errorOfReject,
  type PeerIdentity,
  type PresenceState,
  rejectMessageFor,
  type SessionRole,
} from "@/collab/protocol";
import { SessionOutbox } from "@/collab/session-outbox";
import type {
  CollabSessionOptions,
  SessionEvent,
  SessionListener,
  SessionStatus,
} from "@/collab/session-types";
import type {
  PeerAccess,
  PeerConnectionEvent,
  Transport,
} from "@/collab/transport";

/** Presence is sent at most this often (about 15 per second). */
export const PRESENCE_INTERVAL_MS = Math.round(1000 / 15);

type HelloMessage = Extract<CollabMessage, { type: "hello" }>;

export class CollabSession {
  readonly document: CollabDocument;
  readonly role: SessionRole;
  readonly user: PeerIdentity;
  private readonly transport: Transport;
  private readonly hostPeerId: string | null;
  private readonly listeners = new Set<SessionListener>();
  private readonly unsubscribers: (() => void)[] = [];

  private readonly gate: PeerGate;
  /** Everyone this peer knows about, with their presence. */
  private readonly roster = new PresenceRoster();
  private readonly localPresence: LocalPresence;
  private readonly owners: ChangeOwners;
  private readonly outbox: SessionOutbox;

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
    const clock = options.clock ?? systemClock;
    this.gate = new PeerGate(clock);
    this.owners = new ChangeOwners(this.document);
    this.outbox = new SessionOutbox({
      document: this.document,
      transport: this.transport,
      gate: this.gate,
      role: this.role,
      user: this.user,
      onError: (error, peerId) => this.reportError(error, peerId),
    });
    this.localPresence = new LocalPresence(
      clock,
      options.presenceIntervalMs ?? PRESENCE_INTERVAL_MS,
      () => this.flushPresence()
    );
  }

  get peerId(): string {
    return this.transport.localPeerId;
  }

  /** What this app may do in the session, as the host gave it. */
  get access(): PeerAccess {
    return this.role === "host"
      ? "editor"
      : this.transport.accessOf(this.peerId);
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
      ),
      this.document.onImportError((error, source) =>
        this.importFailed(source, error)
      )
    );
    if (this.role === "guest" && this.hostPeerId) {
      if (this.transport.peers().includes(this.hostPeerId)) {
        this.outbox.sendHello(this.hostPeerId);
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
    this.outbox.sendToAll({ type: "bye", peerId: this.peerId });
    this.localPresence.stop();
    for (const unsubscribe of this.unsubscribers.splice(0)) {
      unsubscribe();
    }
    this.gate.clear();
    this.owners.clear();
    this.roster.clear();
    this.setStatus("closed");
  }

  // -------------------------------------------------------------------------
  // Sending
  // -------------------------------------------------------------------------

  /** Every local commit goes to the host, or (host) to every guest. */
  private broadcastLocal(bytes: Uint8Array): void {
    if (this.access === "editor") {
      this.outbox.sendToAll({ type: "update", origin: this.peerId, bytes });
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
    this.outbox.send(peerId, { type: "presence", ...record });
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
        this.outbox.sendHello(peerId);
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
    try {
      this.dispatch(from, decodeMessage(bytes));
    } catch (error) {
      if (error instanceof CollabVersionError) {
        this.reject(from, error);
      } else {
        this.reportError(error, from);
      }
    }
  }

  private dispatch(from: string, message: CollabMessage): void {
    // The host relays everyone's presence, so only guests are counted.
    if (this.role === "host" && !this.gate.allows(from, message.type)) {
      return;
    }
    if (message.type === "hello") {
      this.handleHello(from, message);
      return;
    }
    if (message.type === "reject") {
      this.refuse(from, errorOfReject(message));
      return;
    }
    if (this.mayNotSend(from, message) || this.gate.hold(from, message)) {
      return;
    }
    this.handle(from, message);
  }

  /** Host: a change from a guest whose invite does not allow changes. */
  private mayNotSend(from: string, message: CollabMessage): boolean {
    return (
      this.role === "host" &&
      (message.type === "update" || message.type === "snapshot") &&
      this.transport.accessOf(from) !== "editor"
    );
  }

  private handleHello(from: string, hello: HelloMessage): void {
    const incompatible = checkHello(hello, this.role);
    if (incompatible) {
      this.reject(from, incompatible);
      return;
    }
    if (!CollabDocument.isVersion(hello.version)) {
      throw new CollabProtocolError("Collaboration hello is damaged");
    }
    const { held, lost } = this.gate.accept(from);
    this.rememberPeer(from, hello.user);
    if (this.role === "host") {
      this.owners.claim(from, hello.docPeerId);
      // Answer, then send what the guest lacks: a snapshot for a newcomer.
      this.outbox.sendHello(from);
      this.outbox.sendMissing(from, hello.version);
      this.sendRosterTo(from);
    } else {
      // Send what the host lacks (edits made while offline).
      if (this.document.hasContent && this.access === "editor") {
        this.outbox.sendMissing(from, hello.version);
      }
      this.sendOwnPresence(from);
    }
    this.setStatus("connected");
    for (const message of held) {
      this.handle(from, message);
    }
    if (lost) {
      this.outbox.requestMissing(from);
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
        this.outbox.send(from, {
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
      this.owners.check(from, bytes);
      this.document.import(bytes, from);
    } catch (error) {
      this.importFailed(from, error);
    }
  }

  private importFailed(from: string | null, error: unknown): void {
    if (from === null) {
      return;
    }
    this.reportError(error, from);
    // Ask for everything again rather than stay behind. Not for forged
    // changes: the same ones would come back.
    if (!(error instanceof ForgedChangesError)) {
      this.outbox.requestMissing(from);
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
    this.outbox.sendToAll(
      { type: "update", origin: source ?? this.peerId, bytes: applied },
      source
    );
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
      this.outbox.sendToAll({ ...message, peerId }, from);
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

  /** Refuses an incompatible peer and tells it why. */
  private reject(peerId: string, error: CollabVersionError): void {
    this.outbox.send(peerId, rejectMessageFor(error));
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
    this.outbox.sendToAll({ type: "bye", peerId });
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
