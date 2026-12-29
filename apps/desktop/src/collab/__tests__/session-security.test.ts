// What a guest can do to the others when its app does not follow the rules.
// The host decides, so these tests let the rogue guest speak the protocol
// directly (`strangers.ts`) and look at what the host and an honest guest
// make of it.

import { describe, expect, test } from "bun:test";
import { LoroDoc } from "loro-crdt";
import { sampleEdit } from "@/collab/__tests__/fixtures";
import {
  convergenceProblems,
  createSession,
  type Peer,
} from "@/collab/__tests__/peers";
import {
  changeOn,
  joinStranger,
  presenceMessage,
} from "@/collab/__tests__/strangers";
import { ForgedChangesError } from "@/collab/document";
import { MAX_HELD_MESSAGES, PRESENCE_RATE, SYNC_RATE } from "@/collab/limits";
import {
  type CollabMessage,
  CollabProtocolError,
  encodeMessage,
} from "@/collab/protocol";
import type { PeerAccess } from "@/collab/transport";
import type { VideoEdit } from "@/studio/types";

const withPadding =
  (padding: number) =>
  (edit: VideoEdit): VideoEdit => ({
    ...edit,
    frame: { ...edit.frame, padding },
  });

const updateFrom = (origin: string, bytes: Uint8Array): CollabMessage => ({
  type: "update",
  origin,
  bytes,
});

const errorsOf = (peer: Peer): Error[] => {
  const errors: Error[] = [];
  peer.session.subscribe((event) => {
    if (event.type === "error") {
      errors.push(event.error);
    }
  });
  return errors;
};

const NOT_EDITORS: readonly PeerAccess[] = ["viewer", "commenter"];

describe("a guest that may not edit", () => {
  for (const access of NOT_EDITORS) {
    test(`changes from a ${access} are not imported and not passed on`, () => {
      const session = createSession(1);
      const { host, guests } = session;
      const stranger = joinStranger(session, "stranger", access);
      stranger.hello();
      // It does see the project.
      const [snapshot] = stranger.ofType("snapshot");
      expect(snapshot.bytes.length).toBeGreaterThan(0);

      const version = host.doc.version();
      const bytes = changeOn(snapshot.bytes, 99, withPadding(0.4));
      stranger.say(updateFrom("stranger", bytes));
      stranger.say(updateFrom("guest-1", bytes));
      stranger.say({ type: "snapshot", bytes });

      expect(host.doc.version()).toEqual(version);
      expect(guests[0].doc.version()).toEqual(version);
      expect(host.doc.edit).toEqual(sampleEdit());
    });
  }

  test("changes sent before the hello are dropped too", () => {
    const session = createSession(0);
    const { host } = session;
    const version = host.doc.version();
    const stranger = joinStranger(session, "stranger", "viewer");
    stranger.say(
      updateFrom(
        "stranger",
        changeOn(host.doc.snapshot(), 99, withPadding(0.4))
      )
    );
    stranger.hello();
    expect(host.doc.version()).toEqual(version);
  });

  test("a guest cannot give itself another role", () => {
    const session = createSession(0);
    const { host } = session;
    const stranger = joinStranger(session, "stranger", "viewer");
    const claims = { docPeerId: "99", access: "editor" };
    stranger.hello(claims);
    const [snapshot] = stranger.ofType("snapshot");
    const update = {
      ...updateFrom("stranger", changeOn(snapshot.bytes, 99, withPadding(0.4))),
      access: "editor",
    };
    stranger.say(update);
    expect(host.doc.edit).toEqual(sampleEdit());
  });

  test("the same change from an editor arrives everywhere", () => {
    const session = createSession(1);
    const { host, guests } = session;
    const stranger = joinStranger(session, "stranger");
    stranger.hello();
    const [snapshot] = stranger.ofType("snapshot");
    stranger.say(
      updateFrom("stranger", changeOn(snapshot.bytes, 99, withPadding(0.4)))
    );
    expect(host.doc.edit.frame.padding).toBe(0.4);
    expect(convergenceProblems([host, ...guests])).toEqual([]);
  });
});

describe("a guest that speaks for others", () => {
  test("presence is always the sender's own", () => {
    const session = createSession(1);
    const { host, guests } = session;
    const stranger = joinStranger(session, "stranger");
    stranger.hello();
    stranger.say(presenceMessage("guest-1", 1000));

    const seenByHost = host.session.peers;
    expect(
      seenByHost.find((peer) => peer.peerId === "guest-1")?.presence
    ).toBeNull();
    expect(
      seenByHost.find((peer) => peer.peerId === "stranger")?.presence
        ?.playheadMs
    ).toBe(1000);
    expect(
      guests[0].session.peers.find((peer) => peer.peerId === "stranger")
        ?.presence?.playheadMs
    ).toBe(1000);
  });

  test("a goodbye only ends the sender's own part", () => {
    const session = createSession(1);
    const { host, guests } = session;
    const stranger = joinStranger(session, "stranger");
    stranger.hello();
    stranger.say({ type: "bye", peerId: "guest-1" });
    expect(host.session.peers.map((peer) => peer.peerId)).toEqual(["guest-1"]);
    expect(guests[0].session.status).toBe("connected");
  });

  test("a guest cannot take the host's place", () => {
    const session = createSession(1);
    const { host } = session;
    const stranger = joinStranger(session, "stranger");
    stranger.hello({ role: "host" });
    expect(stranger.ofType("reject")[0]?.code).toBe("role");
    expect(stranger.ofType("snapshot")).toEqual([]);
    expect(host.session.peers.map((peer) => peer.peerId)).toEqual(["guest-1"]);
  });

  test("changes in the host's name are refused", () => {
    const session = createSession(1);
    const { host, guests } = session;
    const errors = errorsOf(host);
    const stranger = joinStranger(session, "stranger");
    stranger.hello({ docPeerId: "1" });
    const [snapshot] = stranger.ofType("snapshot");
    stranger.say(
      updateFrom("host", changeOn(snapshot.bytes, 1, withPadding(0.4)))
    );
    expect(errors[0]).toBeInstanceOf(ForgedChangesError);
    expect(host.doc.edit).toEqual(sampleEdit());
    // Asking again would only bring the same bytes back.
    expect(stranger.ofType("snapshot-request")).toEqual([]);
    expect(convergenceProblems([host, ...guests])).toEqual([]);
  });

  test("changes in another guest's name are refused, and that guest keeps editing", () => {
    const session = createSession(1);
    const { clock, host, guests } = session;
    const [alice] = guests;
    const errors = errorsOf(host);
    const stranger = joinStranger(session, "stranger");
    // Claims the id Alice's document writes under.
    stranger.hello({ docPeerId: alice.doc.docPeerId });
    const [snapshot] = stranger.ofType("snapshot");
    stranger.say(
      updateFrom("guest-1", changeOn(snapshot.bytes, 2, withPadding(0.4)))
    );
    expect(errors[0]).toBeInstanceOf(ForgedChangesError);
    expect(host.doc.edit).toEqual(sampleEdit());

    alice.doc.applyEdit(withPadding(0.2), "Change padding");
    clock.runAll();
    expect(host.doc.edit.frame.padding).toBe(0.2);
    alice.doc.undo();
    clock.runAll();
    expect(host.doc.edit).toEqual(sampleEdit());
    expect(convergenceProblems([host, alice])).toEqual([]);
  });
});

describe("damaged messages", () => {
  test("a damaged change is refused, asked for again and then applied", () => {
    const session = createSession(0);
    const { host } = session;
    const errors = errorsOf(host);
    const stranger = joinStranger(session, "stranger");
    stranger.hello();
    const [snapshot] = stranger.ofType("snapshot");
    const good = changeOn(snapshot.bytes, 99, withPadding(0.4));
    const damaged = good.slice();
    damaged[damaged.length - 1] = 255 - (damaged.at(-1) ?? 0);

    stranger.say(updateFrom("stranger", damaged));
    expect(errors).toHaveLength(1);
    expect(host.doc.edit).toEqual(sampleEdit());
    expect(stranger.ofType("snapshot-request")).toHaveLength(1);

    stranger.say(updateFrom("stranger", good));
    expect(host.doc.edit.frame.padding).toBe(0.4);
  });

  test("a guest that only sends damage is asked a few times, not for ever", () => {
    const session = createSession(0);
    const stranger = joinStranger(session, "stranger");
    stranger.hello();
    const damaged = encodeMessage(
      updateFrom("stranger", new Uint8Array([1, 2, 3]))
    );
    for (let i = 0; i < 50; i++) {
      stranger.sendRaw(damaged);
    }
    session.clock.runAll();
    const asked = stranger.ofType("snapshot-request").length;
    expect(asked).toBeGreaterThan(0);
    expect(asked).toBeLessThanOrEqual(SYNC_RATE.burst);
    expect(session.host.doc.edit).toEqual(sampleEdit());
  });

  test("a damaged change that waited for the end of a drag does not break the drag", () => {
    const session = createSession(1);
    const { clock, host, guests } = session;
    const errors = errorsOf(host);
    const stranger = joinStranger(session, "stranger");
    stranger.hello();
    const [snapshot] = stranger.ofType("snapshot");
    const good = changeOn(snapshot.bytes, 99, (edit) => ({
      ...edit,
      cursor: { ...edit.cursor, size: 3 },
    }));
    const damaged = good.slice();
    damaged[damaged.length - 1] = 255 - (damaged.at(-1) ?? 0);

    host.doc.begin();
    host.doc.applyEdit(withPadding(0.1), "Padding");
    stranger.say(updateFrom("stranger", damaged));
    stranger.say(updateFrom("stranger", good));
    host.doc.applyEdit(withPadding(0.2), "Padding");
    host.doc.end("Padding");
    clock.runAll();

    expect(errors).toHaveLength(1);
    expect(host.doc.edit.frame.padding).toBe(0.2);
    expect(host.doc.edit.cursor.size).toBe(3);
    expect(host.doc.history.undoLabel).toBe("Padding");
    expect(convergenceProblems([host, ...guests])).toEqual([]);
  });

  test("a hello with a damaged version gets no project", () => {
    const session = createSession(0);
    const errors = errorsOf(session.host);
    const stranger = joinStranger(session, "stranger");
    stranger.hello({ version: new Uint8Array([255, 255, 255]) });
    expect(errors[0]).toBeInstanceOf(CollabProtocolError);
    expect(stranger.received).toEqual([]);
    expect(session.host.session.peers).toEqual([]);
  });

  test("bytes that are no message at all change nothing", () => {
    const session = createSession(0);
    const errors = errorsOf(session.host);
    const stranger = joinStranger(session, "stranger");
    stranger.hello();
    stranger.sendRaw(new Uint8Array(0));
    stranger.sendRaw(new Uint8Array([1, 2, 3, 4]));
    session.clock.runAll();
    expect(errors).toHaveLength(2);
    expect(session.host.session.status).toBe("connected");
    expect(session.host.doc.edit).toEqual(sampleEdit());
  });
});

describe("a guest that sends too much", () => {
  test("presence above the limit is ignored and not passed on", () => {
    const session = createSession(1);
    const { clock, network, guests } = session;
    const stranger = joinStranger(session, "stranger");
    stranger.hello();
    let passedOn = 0;
    guests[0].session.subscribe((event) => {
      if (event.type === "peers") {
        passedOn += 1;
      }
    });
    const before = network.sentCount;
    for (let seq = 1; seq <= 500; seq++) {
      stranger.sendRaw(encodeMessage(presenceMessage("stranger", seq)));
    }
    clock.runAll();
    const relayed = network.sentCount - before - 500;
    expect(relayed).toBeGreaterThan(0);
    // One more than the burst can refill while the messages arrive.
    expect(relayed).toBeLessThanOrEqual(PRESENCE_RATE.burst + 2);
    expect(passedOn).toBeLessThanOrEqual(relayed);
  });

  test("requests for the whole project are answered a few times at most", () => {
    const session = createSession(0);
    const stranger = joinStranger(session, "stranger", "viewer");
    stranger.hello();
    const request = encodeMessage({ type: "snapshot-request", version: null });
    for (let i = 0; i < 100; i++) {
      stranger.sendRaw(request);
    }
    session.clock.runAll();
    expect(stranger.ofType("snapshot").length).toBeLessThanOrEqual(
      SYNC_RATE.burst
    );
  });

  test("reconnecting does not give a new allowance", () => {
    const session = createSession(0);
    const { network } = session;
    const stranger = joinStranger(session, "stranger");
    for (let i = 0; i < 40; i++) {
      stranger.hello();
      network.disconnect("host", "stranger");
      network.connect("host", "stranger");
    }
    const seconds = session.clock.now() / 1000;
    expect(stranger.ofType("snapshot").length).toBeLessThanOrEqual(
      SYNC_RATE.burst + Math.ceil(seconds * SYNC_RATE.perSecond)
    );
    expect(stranger.ofType("snapshot").length).toBeLessThan(40);
  });

  test("messages before the hello are held up to a limit, the rest is asked for", () => {
    const session = createSession(0);
    const { clock, host } = session;
    const stranger = joinStranger(session, "stranger");
    const doc = new LoroDoc();
    doc.setPeerId(99);
    doc.import(host.doc.snapshot());
    const count = MAX_HELD_MESSAGES + 20;
    for (let i = 1; i <= count; i++) {
      const version = doc.oplogVersion();
      doc.getMap("settings").set("later", i);
      doc.commit();
      stranger.sendRaw(
        encodeMessage(
          updateFrom("stranger", doc.export({ mode: "update", from: version }))
        )
      );
    }
    clock.runAll();
    stranger.hello({ docPeerId: "99" });
    const requests = stranger.ofType("snapshot-request");
    expect(requests).toHaveLength(1);

    stranger.say({ type: "snapshot", bytes: doc.export({ mode: "snapshot" }) });
    expect(host.doc.doc.oplogVersion().get("99")).toBe(
      doc.oplogVersion().get("99")
    );
  });
});
