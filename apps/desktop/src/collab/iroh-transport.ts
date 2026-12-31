// The transport between computers: QUIC connections of iroh, made on the
// Rust side (`src-tauri/src/collab`). The host's app is the middle: every
// guest is connected to it and to nobody else.
//
// Rust checks the invites and the seats, says who may do what and connects a
// guest again after a break. This side turns its channel into the `Transport` of the
// session. Events come as JSON, messages as raw bytes on the same channel, so
// their order is kept.

import type { PeerAccess, Transport } from "@/collab/transport";
import { logger } from "@/lib/logger";

/** The Tauri calls this module makes, replaceable in tests. */
export interface CollabCalls {
  invoke: <T>(
    command: string,
    args: Record<string, unknown> | Uint8Array,
    headers?: Record<string, string>
  ) => Promise<T>;
  channel: (onMessage: (message: unknown) => void) => unknown;
}

/** What an invite may allow. */
export type InviteAccess = "editor" | "viewer";

/** Why the network side ended the session for good (`EndReason` in Rust). */
export type SessionEnd =
  | "hostClosed"
  | "removed"
  | "notInvited"
  | "inviteUsed"
  | "wrongVersion";

/** Guest: what this app may do in the session. */
export interface OwnAccess {
  access: InviteAccess;
  /** The invite allows editing, but the host saw no valid seat. */
  seatNeeded: boolean;
}

/** Host: the guest of an invite came in or lost the connection. */
export interface GuestNews {
  inviteId: string;
  peerId: string;
  connected: boolean;
  /** The guest only watches, for want of a seat. */
  seatNeeded: boolean;
}

type NetworkEvent =
  | {
      type: "connected";
      peerId: string;
      access: InviteAccess;
      inviteId: string | null;
      seatNeeded: boolean;
    }
  | ({ type: "access" } & OwnAccess)
  | { type: "disconnected"; peerId: string }
  | { type: "ended"; reason: SessionEnd };

interface Joined extends OwnAccess {
  peerId: string;
  hostPeerId: string;
}

export interface InviteLink {
  id: string;
  link: string;
}

export interface IrohTransportOptions {
  calls: CollabCalls;
  /** The session is over and does not come back by itself. */
  onEnded: (reason: SessionEnd) => void;
  onGuest: (news: GuestNews) => void;
  /**
   * Guest: the host lets this app do more or less than before. Comes between
   * a break and the new connection, so the session can start again with it.
   */
  onAccess: (own: OwnAccess) => void;
}

interface ConnectedPeer {
  access: InviteAccess;
  inviteId: string | null;
}

interface ReceivedMessage {
  from: string;
  bytes: Uint8Array;
}

type MessageHandler = Parameters<Transport["onMessage"]>[0];
type PeerHandler = Parameters<Transport["onPeer"]>[0];

/** `[length of the peer id][peer id][message]`, as `message_body` writes it. */
const parseMessage = (body: ArrayBuffer): ReceivedMessage | null => {
  const all = new Uint8Array(body);
  const start = 1 + (all.at(0) ?? 0);
  if (start === 1 || all.length <= start) {
    return null;
  }
  return {
    from: new TextDecoder().decode(all.subarray(1, start)),
    bytes: all.subarray(start),
  };
};

export class IrohTransport implements Transport {
  /** Guest: the host of the session. */
  hostPeerId: string | null = null;
  /** Guest: only watching for want of a seat. */
  seatNeeded = false;

  private readonly options: IrohTransportOptions;
  private readonly connected = new Map<string, ConnectedPeer>();
  private readonly messageHandlers = new Set<MessageHandler>();
  private readonly peerHandlers = new Set<PeerHandler>();
  /** Messages that came before the session listens; null once it does. */
  private early: ReceivedMessage[] | null = [];
  private ownPeerId = "";
  private ownAccess: InviteAccess = "viewer";
  private left = false;

  constructor(options: IrohTransportOptions) {
    this.options = options;
  }

  // -------------------------------------------------------------------------
  // The session
  // -------------------------------------------------------------------------

  /** Opens a session for a project, with this app as its host. */
  async host(projectId: string): Promise<void> {
    this.ownPeerId = await this.options.calls.invoke<string>("collab_host", {
      projectId,
      events: this.openChannel(),
    });
    this.ownAccess = "editor";
  }

  /** Joins a session. Resolves once the host let this app in. */
  async join(link: string, projectId: string): Promise<void> {
    const joined = await this.options.calls.invoke<Joined>("collab_join", {
      link,
      projectId,
      events: this.openChannel(),
    });
    this.ownPeerId = joined.peerId;
    this.hostPeerId = joined.hostPeerId;
    this.ownAccess = joined.access;
    this.seatNeeded = joined.seatNeeded;
  }

  /** Host: an invite link for one person. */
  invite(access: InviteAccess): Promise<InviteLink> {
    return this.options.calls.invoke<InviteLink>("collab_invite", { access });
  }

  /** Host: takes an invite back and disconnects whoever used it. */
  async revoke(inviteId: string): Promise<void> {
    await this.options.calls.invoke<boolean>("collab_revoke", { inviteId });
  }

  /** Leaves, or ends the session as its host. Also cancels a running join. */
  async leave(): Promise<void> {
    this.left = true;
    this.connected.clear();
    this.early = null;
    try {
      await this.options.calls.invoke<null>("collab_leave", {});
    } catch (error) {
      logger.warn({ err: error }, "[Collab] Leaving the session failed");
    }
  }

  // -------------------------------------------------------------------------
  // Transport
  // -------------------------------------------------------------------------

  get localPeerId(): string {
    return this.ownPeerId;
  }

  peers(): string[] {
    return [...this.connected.keys()];
  }

  accessOf(peerId: string): PeerAccess {
    if (peerId === this.ownPeerId) {
      return this.ownAccess;
    }
    return this.connected.get(peerId)?.access ?? "viewer";
  }

  send(peerId: string, bytes: Uint8Array): void {
    if (!this.connected.has(peerId)) {
      return;
    }
    this.options.calls
      .invoke<null>("collab_send", bytes, { "x-peer-id": peerId })
      .catch((error: unknown) => {
        logger.warn({ err: error }, "[Collab] A message was not sent");
      });
  }

  onMessage(handler: MessageHandler): () => void {
    this.messageHandlers.add(handler);
    if (this.early) {
      // After the caller has subscribed to everything it needs.
      queueMicrotask(() => this.deliverEarly());
    }
    return () => this.messageHandlers.delete(handler);
  }

  onPeer(handler: PeerHandler): () => void {
    this.peerHandlers.add(handler);
    return () => this.peerHandlers.delete(handler);
  }

  // -------------------------------------------------------------------------
  // The channel
  // -------------------------------------------------------------------------

  private openChannel(): unknown {
    return this.options.calls.channel((message) => this.receive(message));
  }

  private receive(message: unknown): void {
    if (this.left) {
      return;
    }
    if (!(message instanceof ArrayBuffer)) {
      this.handleEvent(message as NetworkEvent);
      return;
    }
    const received = parseMessage(message);
    if (!received) {
      return;
    }
    if (this.early) {
      this.early.push(received);
    } else {
      this.deliver(received);
    }
  }

  private deliverEarly(): void {
    const early = this.early ?? [];
    this.early = null;
    for (const message of early) {
      this.deliver(message);
    }
  }

  private deliver({ from, bytes }: ReceivedMessage): void {
    for (const handler of this.messageHandlers) {
      handler(from, bytes);
    }
  }

  private handleEvent(event: NetworkEvent): void {
    if (event.type === "connected") {
      const { peerId, access, inviteId, seatNeeded } = event;
      this.connected.set(peerId, { access, inviteId });
      this.tellPeer({ type: "connected", peerId });
      this.tellGuest(inviteId, { peerId, connected: true, seatNeeded });
    } else if (event.type === "access") {
      const { access, seatNeeded } = event;
      this.ownAccess = access;
      this.seatNeeded = seatNeeded;
      this.options.onAccess({ access, seatNeeded });
    } else if (event.type === "disconnected") {
      const { peerId } = event;
      const peer = this.connected.get(peerId);
      this.connected.delete(peerId);
      this.tellPeer({ type: "disconnected", peerId });
      this.tellGuest(peer?.inviteId ?? null, {
        peerId,
        connected: false,
        seatNeeded: false,
      });
    } else {
      this.options.onEnded(event.reason);
    }
  }

  private tellPeer(event: Parameters<PeerHandler>[0]): void {
    for (const handler of this.peerHandlers) {
      handler(event);
    }
  }

  private tellGuest(
    inviteId: string | null,
    news: Omit<GuestNews, "inviteId">
  ): void {
    if (inviteId) {
      this.options.onGuest({ inviteId, ...news });
    }
  }
}
