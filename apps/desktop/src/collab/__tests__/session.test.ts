import { describe, expect, test } from "bun:test";
import { LoroDoc } from "loro-crdt";
import {
  DURATION_MS,
  invariantErrors,
  sampleEdit,
} from "@/collab/__tests__/fixtures";
import { ManualClock } from "@/collab/clock";
import { CollabDocument } from "@/collab/document";
import { InMemoryNetwork } from "@/collab/memory-transport";
import { normalizeEdit } from "@/collab/normalize";
import {
  COLLAB_PROTOCOL_VERSION,
  type CollabMessage,
  CollabVersionError,
  decodeMessage,
  encodeMessage,
  type PresenceState,
} from "@/collab/protocol";
import { COLLAB_DOC_SCHEMA_VERSION, docToEdit } from "@/collab/schema";
import { CollabSession, PRESENCE_INTERVAL_MS } from "@/collab/session";
import { deepEqual } from "@/studio/lib/history";
import {
  setClipSpeed,
  splitAtOutput,
  trimClipEnd,
  trimClipStart,
} from "@/studio/lib/timeline";

const COLORS = ["#e11d48", "#2563eb", "#16a34a"];

interface Peer {
  id: string;
  session: CollabSession;
  doc: CollabDocument;
}

/**
 * A host and guests on one in-memory network. Latency and jitter are on, so
 * messages overtake each other; the seed and the manual clock make every run
 * identical.
 */
const createSession = (guestCount: number) => {
  const clock = new ManualClock();
  const network = new InMemoryNetwork(clock, {
    latencyMs: 20,
    jitterMs: 40,
    seed: 7,
  });
  const makePeer = (index: number, doc: CollabDocument): Peer => {
    const id = index === 0 ? "host" : `guest-${index}`;
    const session = new CollabSession({
      document: doc,
      transport: network.createTransport(id),
      role: index === 0 ? "host" : "guest",
      hostPeerId: "host",
      user: { name: id, color: COLORS[index % COLORS.length] },
      clock,
    });
    session.start();
    return { id, session, doc };
  };
  const host = makePeer(
    0,
    CollabDocument.create(sampleEdit(), DURATION_MS, { loroPeerId: 1 })
  );
  const guests: Peer[] = [];
  for (let i = 1; i <= guestCount; i++) {
    const guest = makePeer(i, CollabDocument.load(null, { loroPeerId: i + 1 }));
    network.connect("host", guest.id);
    guests.push(guest);
  }
  clock.runAll();
  return { clock, network, host, guests, all: [host, ...guests] };
};

/** Empty when every peer holds the same, valid document. */
const convergenceProblems = (peers: Peer[]): string[] => {
  const [first, ...rest] = peers;
  const problems: string[] = [];
  for (const peer of rest) {
    if (!deepEqual(peer.doc.edit, first.doc.edit)) {
      problems.push(`${peer.id} shows another edit than ${first.id}`);
    }
    if (!deepEqual(peer.doc.doc.toJSON(), first.doc.doc.toJSON())) {
      problems.push(`${peer.id} holds another document than ${first.id}`);
    }
  }
  const edit = first.doc.edit;
  problems.push(...invariantErrors(edit, DURATION_MS));
  // Valid, and the fixes are in the document itself, not only in the view.
  if (!deepEqual(normalizeEdit(edit, DURATION_MS), edit)) {
    problems.push("the edit is not normalized");
  }
  if (!deepEqual(docToEdit(first.doc.doc), edit)) {
    problems.push("the validator's fixes were not written to the document");
  }
  return problems;
};

const zoomAt = (id: string, start: number, end: number) => ({
  id,
  start,
  end,
  scale: 2,
  focus: { mode: "cursor" as const },
  origin: "manual" as const,
});

describe("joining", () => {
  test("guests start empty and receive the host's document", () => {
    const { all } = createSession(2);
    for (const peer of all) {
      expect(peer.session.status).toBe("connected");
      expect(peer.doc.edit).toEqual(sampleEdit());
    }
    expect(all[1].session.peers.map((peer) => peer.peerId)).toEqual(["host"]);
  });
});

describe("concurrent edits", () => {
  test("three peers editing the same clip, zooms and settings converge to a valid edit", () => {
    const { clock, host, guests } = createSession(2);
    const [alice, bob] = guests;

    // All of this happens before any message is delivered.
    host.doc.applyEdit(
      (edit) => ({
        ...edit,
        clips: trimClipStart(edit.clips, "clip-b", 30_000),
        zooms: edit.zooms.map((zoom) => ({
          ...zoom,
          start: 10_000,
          end: 14_000,
        })),
        frame: { ...edit.frame, padding: 0.2 },
      }),
      "Host edits"
    );
    alice.doc.applyEdit(
      (edit) => ({
        ...edit,
        clips: splitAtOutput(edit.clips, 40_000, () => "alice-split"),
        zooms: [...edit.zooms, zoomAt("alice-zoom", 12_000, 16_000)],
        frame: { ...edit.frame, radius: 0.1 },
        camera: { ...edit.camera, size: 0.3 },
      }),
      "Alice edits"
    );
    bob.doc.applyEdit(
      (edit) => ({
        ...edit,
        clips: trimClipEnd(
          splitAtOutput(edit.clips, 30_000, () => "bob-split"),
          "bob-split",
          55_000,
          DURATION_MS
        ),
        zooms: [...edit.zooms, zoomAt("bob-zoom", 30_000, 33_000)],
        cursor: { ...edit.cursor, size: 3 },
        camera: { ...edit.camera, size: 0.4 },
      }),
      "Bob edits"
    );

    clock.runAll();
    expect(convergenceProblems([host, alice, bob])).toEqual([]);
    const edit = host.doc.edit;

    // Different properties of one object all survive.
    expect(edit.frame.padding).toBe(0.2);
    expect(edit.frame.radius).toBe(0.1);
    expect(edit.cursor.size).toBe(3);
    // The same property: one of the two values, the same everywhere.
    expect([0.3, 0.4]).toContain(edit.camera.size);
    // Every added zoom is kept where it fits; the overlap was resolved.
    expect(edit.zooms.map((zoom) => zoom.id)).toEqual([
      "zoom-1",
      "alice-zoom",
      "bob-zoom",
    ]);
    expect(edit.zooms[1].start).toBe(14_000);
    // The host's trim of clip-b's start is kept, and both splits survive
    // (whichever end of clip-b won, the validator removed the overlap).
    expect(edit.clips.map((clip) => clip.id)).toEqual([
      "clip-a",
      "clip-b",
      "bob-split",
      "alice-split",
    ]);
    expect(edit.clips[1].sourceStart).toBe(30_000);
    expect(edit.clips[2].sourceEnd).toBe(55_000);
    expect(edit.clips[3].sourceEnd).toBe(DURATION_MS);
  });

  test("an offline guest's edits merge when it reconnects, and lost messages are re-sent", () => {
    const { clock, network, host, guests } = createSession(2);
    const [alice, bob] = guests;

    // Alice edits and drops off before her update arrives.
    alice.doc.applyEdit(
      (edit) => ({ ...edit, audio: { ...edit.audio, muted: true } }),
      "Mute"
    );
    clock.advance(5);
    network.disconnect("host", alice.id);
    expect(alice.session.status).toBe("offline");

    // Offline: she keeps editing, and so do the others.
    alice.doc.applyEdit((edit) => ({ ...edit, zooms: [] }), "Delete zoom");
    host.doc.applyEdit(
      (edit) => ({ ...edit, clips: setClipSpeed(edit.clips, "clip-a", 2) }),
      "Change speed"
    );
    bob.doc.applyEdit(
      (edit) => ({ ...edit, frame: { ...edit.frame, shadow: 0.1 } }),
      "Change frame"
    );
    clock.runAll();
    expect(network.droppedCount).toBeGreaterThan(0);
    expect(host.doc.edit.audio.muted).toBe(false);

    network.connect("host", alice.id);
    clock.runAll();
    expect(convergenceProblems([host, alice, bob])).toEqual([]);
    const edit = host.doc.edit;
    expect(alice.session.status).toBe("connected");
    expect(edit.audio.muted).toBe(true);
    expect(edit.zooms).toEqual([]);
    expect(edit.clips[0].speed).toBe(2);
    expect(edit.frame.shadow).toBe(0.1);
  });
});

describe("undo", () => {
  test("undo reverts only your own edit, and everyone sees it", () => {
    const { clock, host, guests } = createSession(2);
    const [alice, bob] = guests;
    const original = sampleEdit().frame;

    alice.doc.applyEdit(
      (edit) => ({ ...edit, frame: { ...edit.frame, padding: 0.3 } }),
      "Change padding"
    );
    bob.doc.applyEdit(
      (edit) => ({ ...edit, frame: { ...edit.frame, shadow: 0.9 } }),
      "Change shadow"
    );
    clock.runAll();
    expect(alice.doc.history.undoLabel).toBe("Change padding");

    expect(alice.doc.undo()).toBe(true);
    clock.runAll();
    expect(convergenceProblems([host, alice, bob])).toEqual([]);
    const edit = host.doc.edit;
    expect(edit.frame.padding).toBe(original.padding);
    expect(edit.frame.shadow).toBe(0.9);
    expect(alice.doc.history.canUndo).toBe(false);
    expect(alice.doc.history.redoLabel).toBe("Change padding");
    expect(bob.doc.history.undoLabel).toBe("Change shadow");
  });

  test("a drag is one undo step, even when remote edits arrive during it", () => {
    const { clock, host, guests } = createSession(1);
    const [alice] = guests;

    alice.doc.begin();
    for (const end of [50_000, 45_000, 40_000]) {
      alice.doc.applyEdit(
        (edit) => ({
          ...edit,
          clips: trimClipEnd(edit.clips, "clip-b", end, DURATION_MS),
        }),
        "Trim clip"
      );
      host.doc.applyEdit(
        (edit) => ({ ...edit, cursor: { ...edit.cursor, size: end / 10_000 } }),
        "Change cursor"
      );
      clock.runAll();
    }
    alice.doc.end("Trim clip");
    clock.runAll();
    expect(convergenceProblems([host, alice])).toEqual([]);
    expect(alice.doc.history.undoLabel).toBe("Trim clip");

    alice.doc.undo();
    clock.runAll();
    expect(convergenceProblems([host, alice])).toEqual([]);
    const edit = host.doc.edit;
    expect(edit.clips[1].sourceEnd).toBe(60_000);
    expect(edit.cursor.size).toBe(4);
    expect(alice.doc.history.canUndo).toBe(false);
  });
});

describe("presence", () => {
  const state = (playheadMs: number): PresenceState => ({
    playheadMs,
    selection: { kind: "clip", id: "clip-a" },
    cursor: { area: "timeline", x: 0.5, y: 0.5 },
  });

  test("is throttled, reaches everyone, and is never stored", () => {
    const { clock, network, host, guests } = createSession(2);
    const [alice, bob] = guests;
    const version = host.doc.version();
    const sentBefore = network.sentCount;

    for (let i = 1; i <= 10; i++) {
      alice.session.setPresence(state(i * 100));
    }
    clock.advance(PRESENCE_INTERVAL_MS);
    clock.runAll();

    // First state at once, the latest one interval later; each relayed once.
    expect(network.sentCount - sentBefore).toBe(4);
    const seenByBob = bob.session.peers.find((p) => p.peerId === alice.id);
    expect(seenByBob?.presence?.playheadMs).toBe(1000);
    expect(seenByBob?.user.color).toBe(COLORS[1]);

    // Nothing reached the document.
    expect(host.doc.version()).toEqual(version);
    const reloaded = new LoroDoc();
    reloaded.import(host.doc.snapshot());
    expect(JSON.stringify(reloaded.toJSON())).not.toContain("playheadMs");

    // And it disappears with the peer.
    network.disconnect("host", alice.id);
    clock.runAll();
    expect(bob.session.peers.map((p) => p.peerId)).toEqual(["host"]);
  });
});

describe("versions", () => {
  const hello = (protocol: number, docSchema: number): CollabMessage => ({
    type: "hello",
    protocol,
    docSchema,
    role: "guest",
    user: { name: "Old app", color: "#000000" },
    version: new Uint8Array(0),
  });

  test("the host rejects a peer with another protocol or document layout", () => {
    for (const [protocol, docSchema, code] of [
      [COLLAB_PROTOCOL_VERSION + 1, COLLAB_DOC_SCHEMA_VERSION, "protocol"],
      [COLLAB_PROTOCOL_VERSION, COLLAB_DOC_SCHEMA_VERSION + 1, "schema"],
    ] as const) {
      const { clock, network, host } = createSession(0);
      const errors: Error[] = [];
      host.session.subscribe((event) => {
        if (event.type === "error") {
          errors.push(event.error);
        }
      });
      const stranger = network.createTransport("stranger");
      const replies: CollabMessage[] = [];
      stranger.onMessage((_from, bytes) => replies.push(decodeMessage(bytes)));
      network.connect("host", "stranger");

      stranger.send(
        "host",
        encodeMessage(hello(protocol, docSchema), protocol)
      );
      // Its edits are ignored too.
      stranger.send(
        "host",
        encodeMessage(
          { type: "update", origin: "stranger", bytes: new Uint8Array([1]) },
          protocol
        )
      );
      clock.runAll();

      expect(replies).toHaveLength(1);
      expect(replies[0]).toMatchObject({ type: "reject", code });
      expect(errors[0]).toBeInstanceOf(CollabVersionError);
      expect(errors[0].message).toContain("Update Backstage");
      expect(host.session.peers).toEqual([]);
      expect(host.doc.edit).toEqual(sampleEdit());
    }
  });

  test("a guest that meets a newer host stops with a clear error", () => {
    const clock = new ManualClock();
    const network = new InMemoryNetwork(clock);
    const newerHost = network.createTransport("host");
    newerHost.onMessage((from) => {
      newerHost.send(
        from,
        encodeMessage(
          {
            type: "hello",
            protocol: COLLAB_PROTOCOL_VERSION + 1,
            docSchema: COLLAB_DOC_SCHEMA_VERSION,
            role: "host",
            user: { name: "Newer", color: "#ffffff" },
            version: new Uint8Array(0),
          },
          COLLAB_PROTOCOL_VERSION + 1
        )
      );
    });
    const guest = new CollabSession({
      document: CollabDocument.load(null),
      transport: network.createTransport("guest"),
      role: "guest",
      hostPeerId: "host",
      user: { name: "Guest", color: "#000000" },
      clock,
    });
    guest.start();
    network.connect("host", "guest");
    clock.runAll();

    expect(guest.status).toBe("rejected");
    expect(guest.error).toBeInstanceOf(CollabVersionError);
    expect(guest.error?.message).toContain("the other app is newer");
    expect(guest.document.hasContent).toBe(false);
  });
});
