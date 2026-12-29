// The collab commands of the Rust side (`src-tauri/src/collab`) played
// between pages or stores, for tests and the browser harness: same commands,
// same events, same rules for invites, no network. Never part of the app.

import type {
  CollabCalls,
  InviteAccess,
  SessionEnd,
} from "@/collab/iroh-transport";

type FakeBody =
  | { kind: "knock"; secret: string; project: string }
  | { kind: "welcome"; access: InviteAccess }
  | { kind: "refused"; reason: string }
  | { kind: "message"; bytes: Uint8Array }
  | { kind: "ended"; reason: SessionEnd }
  | { kind: "gone" };

type FakePacket = FakeBody & { from: string; to: string };

/** Carries packets to every other app. */
export interface FakeWire {
  post: (packet: FakePacket) => void;
  listen: (handler: (packet: FakePacket) => void) => void;
}

interface FakeInvite {
  id: string;
  secret: string;
  access: InviteAccess;
  peerId: string | null;
}

interface FakeSession {
  peerId: string;
  tell: (message: unknown) => void;
  /** Host. */
  project: string;
  invites: FakeInvite[];
  /** Guest. */
  link: { host: string; secret: string } | null;
  answer: { resolve: (value: unknown) => void; reject: (e: unknown) => void };
  connected: Set<string>;
}

const PREFIX = "backstage://join/";

const newId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");

const frame = (from: string, bytes: Uint8Array): ArrayBuffer => {
  const id = new TextEncoder().encode(from);
  const body = new Uint8Array(1 + id.length + bytes.length);
  body[0] = id.length;
  body.set(id, 1);
  body.set(bytes, 1 + id.length);
  return body.buffer;
};

/** Wires for several apps in one page. Packets arrive a moment later. */
export const createFakeNetwork = (): (() => FakeWire) => {
  const handlers = new Set<(packet: FakePacket) => void>();
  return () => {
    let own: ((packet: FakePacket) => void) | null = null;
    return {
      post: (packet) => {
        for (const handler of handlers) {
          if (handler !== own) {
            queueMicrotask(() => handler(packet));
          }
        }
      },
      listen: (handler) => {
        own = handler;
        handlers.add(handler);
      },
    };
  };
};

export class FakeIroh implements CollabCalls {
  private readonly wire: FakeWire;
  private readonly guestId = newId();
  private session: FakeSession | null = null;

  constructor(wire: FakeWire) {
    this.wire = wire;
    wire.listen((packet) => {
      if (this.session && packet.to === this.session.peerId) {
        this.receive(this.session, packet);
      }
    });
  }

  channel(onMessage: (message: unknown) => void): unknown {
    return { onmessage: onMessage };
  }

  async invoke<T>(
    command: string,
    args: Record<string, unknown> | Uint8Array,
    headers: Record<string, string> = {}
  ): Promise<T> {
    if (args instanceof Uint8Array) {
      this.send(headers["x-peer-id"] ?? "", args);
      return null as T;
    }
    return (await this.run(command, args)) as T;
  }

  /** Cuts the connection of a guest, as a network break does. */
  cut(): void {
    const { session } = this;
    if (session?.link) {
      this.post(session, session.link.host, { kind: "gone" });
      this.disconnect(session, session.link.host);
    }
  }

  /** The guest reaches the host again. */
  reconnect(): void {
    if (this.session?.link) {
      this.knock(this.session, this.session.link);
    }
  }

  private run(command: string, args: Record<string, unknown>): unknown {
    switch (command) {
      case "collab_host":
        this.leave();
        this.session = this.open(newId(), args, null);
        return this.session.peerId;
      case "collab_invite":
        return this.invite(args.access as InviteAccess);
      case "collab_revoke":
        return this.revoke(String(args.inviteId));
      case "collab_join":
        return this.join(args);
      case "collab_leave":
        this.leave();
        return null;
      default:
        throw new Error(`Unknown command ${command}`);
    }
  }

  private open(
    peerId: string,
    args: Record<string, unknown>,
    link: FakeSession["link"]
  ): FakeSession {
    const events = args.events as { onmessage: (message: unknown) => void };
    return {
      peerId,
      tell: (message) => events.onmessage(message),
      project: String(args.projectId),
      invites: [],
      link,
      answer: { resolve: () => undefined, reject: () => undefined },
      connected: new Set(),
    };
  }

  private invite(access: InviteAccess): { id: string; link: string } {
    if (!this.session) {
      throw new Error("No session is open.");
    }
    const invite = { id: newId(), secret: newId(), access, peerId: null };
    this.session.invites.push(invite);
    return {
      id: invite.id,
      link: `${PREFIX}${this.session.peerId}.${invite.secret}`,
    };
  }

  private revoke(inviteId: string): boolean {
    const { session } = this;
    const invite = session?.invites.find(({ id }) => id === inviteId);
    if (!(session && invite)) {
      return false;
    }
    session.invites = session.invites.filter((other) => other !== invite);
    if (invite.peerId && session.connected.has(invite.peerId)) {
      this.post(session, invite.peerId, { kind: "ended", reason: "removed" });
      this.disconnect(session, invite.peerId);
    }
    return true;
  }

  private join(args: Record<string, unknown>): Promise<unknown> {
    const link = String(args.link);
    const [host, secret] = link.slice(PREFIX.length).split(".");
    if (!(link.startsWith(PREFIX) && host && secret)) {
      throw new Error("This is not a Backstage invite link.");
    }
    this.leave();
    const session = this.open(this.guestId, args, { host, secret });
    this.session = session;
    return new Promise((resolve, reject) => {
      session.answer = { resolve, reject };
      this.knock(session, { host, secret });
    });
  }

  private knock(
    session: FakeSession,
    { host, secret }: { host: string; secret: string }
  ): void {
    this.post(session, host, {
      kind: "knock",
      secret,
      project: session.project,
    });
  }

  private send(peerId: string, bytes: Uint8Array): void {
    if (this.session?.connected.has(peerId)) {
      this.post(this.session, peerId, {
        kind: "message",
        bytes: bytes.slice(),
      });
    }
  }

  private leave(): void {
    const { session } = this;
    this.session = null;
    if (!session) {
      return;
    }
    session.answer.reject("Cancelled");
    for (const peerId of session.connected) {
      this.post(
        session,
        peerId,
        session.link
          ? { kind: "gone" }
          : { kind: "ended", reason: "hostClosed" }
      );
    }
  }

  private receive(session: FakeSession, packet: FakePacket): void {
    const { from } = packet;
    if (packet.kind === "knock") {
      this.admit(session, from, packet.secret, packet.project);
    } else if (packet.kind === "welcome") {
      this.connect(session, from, "editor", null);
      session.answer.resolve({
        peerId: session.peerId,
        hostPeerId: from,
        access: packet.access,
      });
    } else if (packet.kind === "refused") {
      this.session = null;
      session.answer.reject(packet.reason);
    } else if (packet.kind === "message") {
      session.tell(frame(from, packet.bytes));
    } else if (packet.kind === "ended") {
      this.session = null;
      this.disconnect(session, from);
      session.tell({ type: "ended", reason: packet.reason });
    } else {
      this.disconnect(session, from);
    }
  }

  private admit(
    session: FakeSession,
    guest: string,
    secret: string,
    project: string
  ): void {
    const invite = session.invites.find((other) => other.secret === secret);
    if (!invite || project !== session.project) {
      this.post(session, guest, {
        kind: "refused",
        reason: "This invite is not valid any more.",
      });
      return;
    }
    if (invite.peerId && invite.peerId !== guest) {
      this.post(session, guest, {
        kind: "refused",
        reason: "Someone else used this invite.",
      });
      return;
    }
    invite.peerId = guest;
    this.post(session, guest, { kind: "welcome", access: invite.access });
    this.connect(session, guest, invite.access, invite.id);
  }

  private connect(
    session: FakeSession,
    peerId: string,
    access: InviteAccess,
    inviteId: string | null
  ): void {
    session.connected.add(peerId);
    session.tell({ type: "connected", peerId, access, inviteId });
  }

  private disconnect(session: FakeSession, peerId: string): void {
    if (session.connected.delete(peerId)) {
      session.tell({ type: "disconnected", peerId });
    }
  }

  private post(session: FakeSession, to: string, body: FakeBody): void {
    this.wire.post({ ...body, from: session.peerId, to });
  }
}
