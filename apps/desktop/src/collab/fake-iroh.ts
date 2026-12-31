// The collab commands of the Rust side (`src-tauri/src/collab`) played
// between pages or stores, for tests and the browser harness: same commands,
// same events, same rules for invites and seats, no network and no gateway.
// Never part of the app.

import type { SeatAnswer } from "@/collab/gateway";
import type {
  CollabCalls,
  InviteAccess,
  OwnAccess,
  SessionEnd,
} from "@/collab/iroh-transport";

type FakeBody =
  | { kind: "knock"; secret: string; project: string; seat: boolean }
  | ({ kind: "welcome" } & OwnAccess)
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
  /** Guest: what the host lets this app do; null until it is let in. */
  own: OwnAccess | null;
  answer: { resolve: (value: unknown) => void; reject: (e: unknown) => void };
  connected: Set<string>;
}

const PREFIX = "backstage://join/";
const DAY_MS = 24 * 60 * 60 * 1000;

/** The gateway's answer to an app with a seat. */
export const grantedSeat = (): SeatAnswer => ({
  outcome: "granted",
  expiresAt: new Date(Date.now() + DAY_MS).toISOString(),
});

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
  private hasGuestSeat = false;
  /** What the gateway says when this app asks for a seat. */
  gateway: () => SeatAnswer | Promise<SeatAnswer> = grantedSeat;
  /** The commands called so far. */
  readonly commands: string[] = [];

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

  /** The seat of a guest ends: the host drops it and it comes back. */
  endSeat(): void {
    this.hasGuestSeat = false;
    this.cut();
    this.reconnect();
  }

  private run(command: string, args: Record<string, unknown>): unknown {
    this.commands.push(command);
    switch (command) {
      case "collab_seat":
        return this.seat(args.hosting === true);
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
        this.hasGuestSeat = false;
        this.leave();
        return null;
      default:
        throw new Error(`Unknown command ${command}`);
    }
  }

  private async seat(hosting: boolean): Promise<SeatAnswer> {
    const answer = await this.gateway();
    if (answer.outcome === "granted" && !hosting) {
      this.hasGuestSeat = true;
      if (this.session?.own?.seatNeeded) {
        this.cut();
        this.reconnect();
      }
    }
    return answer;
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
      own: null,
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
      seat: this.hasGuestSeat,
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
      this.admit(session, packet);
    } else if (packet.kind === "welcome") {
      const { access, seatNeeded } = packet;
      this.welcomed(session, from, { access, seatNeeded });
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

  private welcomed(session: FakeSession, host: string, own: OwnAccess): void {
    const before = session.own;
    session.own = own;
    if (before && before.seatNeeded !== own.seatNeeded) {
      session.tell({ type: "access", ...own });
    }
    this.connect(session, host, null, { access: "editor", seatNeeded: false });
    session.answer.resolve({
      peerId: session.peerId,
      hostPeerId: host,
      ...own,
    });
  }

  private admit(
    session: FakeSession,
    {
      from: guest,
      secret,
      project,
      seat,
    }: Extract<FakePacket, { kind: "knock" }>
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
    // As the host's Rust side does it: an editor needs a seat.
    const seatNeeded = invite.access === "editor" && !seat;
    const own: OwnAccess = {
      access: seatNeeded ? "viewer" : invite.access,
      seatNeeded,
    };
    this.post(session, guest, { kind: "welcome", ...own });
    this.connect(session, guest, invite.id, own);
  }

  private connect(
    session: FakeSession,
    peerId: string,
    inviteId: string | null,
    own: OwnAccess
  ): void {
    session.connected.add(peerId);
    session.tell({ type: "connected", peerId, inviteId, ...own });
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
