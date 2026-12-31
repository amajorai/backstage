import { describe, expect, test } from "bun:test";
import {
  type CollabCalls,
  type GuestNews,
  IrohTransport,
  type OwnAccess,
  type SessionEnd,
} from "@/collab/iroh-transport";
import type { PeerConnectionEvent } from "@/collab/transport";

const HOST = "a".repeat(64);
const GUEST = "b".repeat(64);

interface Call {
  command: string;
  args: Record<string, unknown> | Uint8Array;
  headers?: Record<string, string>;
}

/** A transport whose Rust side is this test. */
const createTransport = (answers: Record<string, unknown> = {}) => {
  const calls: Call[] = [];
  const ended: SessionEnd[] = [];
  const guests: GuestNews[] = [];
  const access: OwnAccess[] = [];
  let tell: (message: unknown) => void = () => undefined;
  const fake: CollabCalls = {
    invoke: <T>(
      command: string,
      args: Call["args"],
      headers?: Record<string, string>
    ) => {
      calls.push({ command, args, headers });
      return Promise.resolve((answers[command] ?? null) as T);
    },
    channel: (onMessage) => {
      tell = onMessage;
      return "the channel";
    },
  };
  const transport = new IrohTransport({
    calls: fake,
    onEnded: (reason) => ended.push(reason),
    onGuest: (news) => guests.push(news),
    onAccess: (own) => access.push(own),
  });
  return {
    transport,
    calls,
    ended,
    guests,
    access,
    tell: (message: unknown) => tell(message),
  };
};

const body = (from: string, ...bytes: number[]): ArrayBuffer =>
  new Uint8Array([from.length, ...new TextEncoder().encode(from), ...bytes])
    .buffer;

const connected = (
  access = "editor",
  inviteId: string | null = "invite-1",
  seatNeeded = false
) => ({
  type: "connected",
  peerId: GUEST,
  access,
  inviteId,
  seatNeeded,
});

describe("iroh transport", () => {
  test("a host is an editor and gives every guest the access of its invite", async () => {
    const { transport, calls, guests, tell } = createTransport({
      collab_host: HOST,
    });
    await transport.host("p1");
    expect(calls[0]).toMatchObject({
      command: "collab_host",
      args: { projectId: "p1", events: "the channel" },
    });
    expect(transport.localPeerId).toBe(HOST);
    expect(transport.hostPeerId).toBeNull();
    expect(transport.accessOf(HOST)).toBe("editor");
    expect(transport.accessOf(GUEST)).toBe("viewer");

    const events: PeerConnectionEvent[] = [];
    transport.onPeer((event) => events.push(event));
    tell(connected("viewer"));
    expect(transport.peers()).toEqual([GUEST]);
    expect(transport.accessOf(GUEST)).toBe("viewer");
    tell({ type: "disconnected", peerId: GUEST });
    tell(connected("editor"));
    expect(transport.accessOf(GUEST)).toBe("editor");
    expect(events.map(({ type }) => type)).toEqual([
      "connected",
      "disconnected",
      "connected",
    ]);
    const guest = { inviteId: "invite-1", peerId: GUEST, seatNeeded: false };
    expect(guests).toEqual([
      { ...guest, connected: true },
      { ...guest, connected: false },
      { ...guest, connected: true },
    ]);
  });

  test("a host hears that a guest watches for want of a seat", async () => {
    const { transport, guests, tell } = createTransport({ collab_host: HOST });
    await transport.host("p1");
    tell(connected("viewer", "invite-1", true));
    expect(transport.accessOf(GUEST)).toBe("viewer");
    expect(guests).toMatchObject([{ connected: true, seatNeeded: true }]);
  });

  test("a guest's access changes with the word of the host", async () => {
    const { transport, access, ended, tell } = createTransport({
      collab_join: {
        peerId: GUEST,
        hostPeerId: HOST,
        access: "viewer",
        seatNeeded: true,
      },
    });
    await transport.join("backstage://join/x", "p1");
    expect(transport.seatNeeded).toBe(true);
    tell({ type: "access", access: "editor", seatNeeded: false });
    expect(transport.accessOf(GUEST)).toBe("editor");
    expect(transport.seatNeeded).toBe(false);
    expect(access).toEqual([{ access: "editor", seatNeeded: false }]);
    expect(ended).toEqual([]);
  });

  test("a guest knows the host and its own access before the session starts", async () => {
    const { transport } = createTransport({
      collab_join: {
        peerId: GUEST,
        hostPeerId: HOST,
        access: "viewer",
        seatNeeded: false,
      },
    });
    await transport.join("backstage://join/x", "p1");
    expect(transport.hostPeerId).toBe(HOST);
    expect(transport.accessOf(GUEST)).toBe("viewer");
  });

  test("messages from before the session listens arrive first, in order", async () => {
    const { transport, tell } = createTransport({ collab_host: HOST });
    await transport.host("p1");
    tell(connected());
    tell(body(GUEST, 1));
    tell(body(GUEST, 2, 2));
    const received: [string, number[]][] = [];
    transport.onMessage((from, bytes) => received.push([from, [...bytes]]));
    tell(body(GUEST, 3));
    expect(received).toEqual([]);
    await Promise.resolve();
    tell(body(GUEST, 4));
    expect(received).toEqual([
      [GUEST, [1]],
      [GUEST, [2, 2]],
      [GUEST, [3]],
      [GUEST, [4]],
    ]);
  });

  test("a body without a peer or a message is ignored", async () => {
    const { transport, tell } = createTransport({ collab_host: HOST });
    await transport.host("p1");
    let count = 0;
    transport.onMessage(() => {
      count += 1;
    });
    await Promise.resolve();
    tell(new ArrayBuffer(0));
    tell(new Uint8Array([0, 1, 2]).buffer);
    tell(body(GUEST));
    expect(count).toBe(0);
  });

  test("sends raw bytes to connected peers only", async () => {
    const { transport, calls, tell } = createTransport({ collab_host: HOST });
    await transport.host("p1");
    transport.send(GUEST, new Uint8Array([1]));
    expect(calls).toHaveLength(1);
    tell(connected());
    transport.send(GUEST, new Uint8Array([7, 8]));
    expect(calls[1]).toEqual({
      command: "collab_send",
      args: new Uint8Array([7, 8]),
      headers: { "x-peer-id": GUEST },
    });
  });

  test("after leaving nothing goes out or comes in", async () => {
    const { transport, calls, ended, tell } = createTransport({
      collab_host: HOST,
    });
    await transport.host("p1");
    tell(connected());
    let count = 0;
    transport.onMessage(() => {
      count += 1;
    });
    await transport.leave();
    expect(calls.at(-1)?.command).toBe("collab_leave");
    tell(body(GUEST, 1));
    tell({ type: "ended", reason: "hostClosed" });
    transport.send(GUEST, new Uint8Array([1]));
    expect(count).toBe(0);
    expect(ended).toEqual([]);
    expect(calls.at(-1)?.command).toBe("collab_leave");
  });

  test("says when the session is over for good", async () => {
    const { transport, ended, tell } = createTransport({
      collab_join: {
        peerId: GUEST,
        hostPeerId: HOST,
        access: "editor",
        seatNeeded: false,
      },
    });
    await transport.join("backstage://join/x", "p1");
    tell({ type: "ended", reason: "removed" });
    expect(ended).toEqual(["removed"]);
  });
});
