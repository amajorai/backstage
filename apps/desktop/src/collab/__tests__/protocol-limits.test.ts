import { describe, expect, test } from "bun:test";
import { presenceMessage } from "@/collab/__tests__/strangers";
import { ManualClock } from "@/collab/clock";
import { CollabDocument } from "@/collab/document";
import {
  MAX_ACTIVITY_LENGTH,
  MAX_FRAME_BYTES,
  MAX_HEADER_BYTES,
  MAX_ID_LENGTH,
  MAX_NAME_LENGTH,
  RateLimiter,
} from "@/collab/limits";
import { InMemoryNetwork } from "@/collab/memory-transport";
import { PeerGate } from "@/collab/peer-gate";
import {
  type CollabMessage,
  CollabProtocolError,
  decodeMessage,
  encodeMessage,
} from "@/collab/protocol";
import { SessionOutbox } from "@/collab/session-outbox";

/** A message as another app could write it, with any fields. */
const frameWith = (header: Record<string, unknown>): Uint8Array =>
  encodeMessage(header as unknown as CollabMessage);

const USER = { name: "Ada", color: "#123456" };

const readPresence = (fields: Record<string, unknown>) => {
  const message = decodeMessage(
    frameWith({
      type: "presence",
      peerId: "p",
      user: USER,
      seq: 1,
      state: {},
      ...fields,
    })
  );
  if (message.type !== "presence") {
    throw new Error("Not a presence message");
  }
  return message;
};

describe("size limits", () => {
  test("a frame above the limit is refused before it is read", () => {
    const frame = new Uint8Array(MAX_FRAME_BYTES + 1);
    frame.set(encodeMessage(presenceMessage("p", 1)));
    expect(() => decodeMessage(frame)).toThrow("too large");
  });

  test("a header above the limit is refused, also when the frame is long enough", () => {
    const frame = new Uint8Array(MAX_HEADER_BYTES * 2);
    frame.set(encodeMessage(presenceMessage("p", 1)));
    new DataView(frame.buffer).setUint32(6, MAX_HEADER_BYTES + 1);
    expect(() => decodeMessage(frame)).toThrow("header is too large");
  });

  test("a header longer than the frame is refused", () => {
    const frame = encodeMessage(presenceMessage("p", 1));
    new DataView(frame.buffer).setUint32(6, MAX_HEADER_BYTES);
    expect(() => decodeMessage(frame)).toThrow("truncated");
  });

  test("a project above the limit is reported, not sent", () => {
    const network = new InMemoryNetwork(new ManualClock());
    const errors: unknown[] = [];
    const outbox = new SessionOutbox({
      document: CollabDocument.load(null),
      transport: network.createTransport("host"),
      gate: new PeerGate(new ManualClock()),
      role: "host",
      user: USER,
      onError: (error) => errors.push(error),
    });
    network.createTransport("guest");
    network.connect("host", "guest");
    outbox.send("guest", {
      type: "snapshot",
      bytes: new Uint8Array(MAX_FRAME_BYTES),
    });
    expect(network.sentCount).toBe(0);
    expect(errors[0]).toBeInstanceOf(CollabProtocolError);
  });
});

describe("texts and values of another peer", () => {
  test("a long name is cut, and only a hex colour is taken", () => {
    const long = "x".repeat(MAX_NAME_LENGTH * 3);
    expect(readPresence({ user: { ...USER, name: long } }).user.name).toBe(
      "x".repeat(MAX_NAME_LENGTH)
    );
    for (const color of ["red", "url(//server/x)", "#12345", "#123456;x:y"]) {
      expect(readPresence({ user: { ...USER, color } }).user.color).toBe("");
    }
    expect(readPresence({ user: { ...USER, color: "#abc" } }).user.color).toBe(
      "#abc"
    );
  });

  test("an empty or overlong id is refused", () => {
    for (const peerId of ["", "x".repeat(MAX_ID_LENGTH + 1), 7, null]) {
      expect(() => readPresence({ peerId })).toThrow(CollabProtocolError);
    }
  });

  test("presence keeps known fields only, with values in range", () => {
    const { state, user } = readPresence({
      user: { ...USER, email: "someone@example.com" },
      state: {
        playheadMs: "soon",
        selection: { kind: "clip", id: "c1", more: true },
        cursor: { area: "timeline", x: -4, y: 9 },
        activity: "y".repeat(MAX_ACTIVITY_LENGTH * 2),
        extra: "z",
      },
    });
    expect(user).toEqual(USER);
    expect(state).toEqual({
      playheadMs: null,
      selection: { kind: "clip", id: "c1" },
      cursor: { area: "timeline", x: 0, y: 1 },
      activity: "y".repeat(MAX_ACTIVITY_LENGTH),
    });
  });

  test("a selection or pointer of an unknown kind is no selection or pointer", () => {
    const { state } = readPresence({
      state: {
        selection: { kind: "project", id: "p" },
        cursor: { area: "desktop", x: 0, y: 0 },
      },
    });
    expect(state).toEqual({ playheadMs: null, selection: null, cursor: null });
  });

  test("an unknown message type is refused", () => {
    expect(() => decodeMessage(frameWith({ type: "run" }))).toThrow(
      CollabProtocolError
    );
  });
});

test("a rate limit gives a burst at once and then a steady rate", () => {
  const clock = new ManualClock();
  const limiter = new RateLimiter(clock, { burst: 3, perSecond: 2 });
  const takeAll = (): number => {
    let taken = 0;
    while (limiter.take()) {
      taken += 1;
    }
    return taken;
  };
  expect(takeAll()).toBe(3);
  clock.advance(1000);
  expect(takeAll()).toBe(2);
  clock.advance(60_000);
  expect(takeAll()).toBe(3);
});
