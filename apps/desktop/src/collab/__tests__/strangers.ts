// Test support: a guest whose app does not follow the rules. It speaks the
// real protocol over the in-memory network, but sends whatever a test tells
// it to, so the tests check what the host does and not what our own guest
// code is kind enough to leave out.

import { LoroDoc } from "loro-crdt";
import type { ManualClock } from "@/collab/clock";
import type { InMemoryNetwork } from "@/collab/memory-transport";
import {
  COLLAB_PROTOCOL_VERSION,
  type CollabMessage,
  decodeMessage,
  encodeMessage,
  type PresenceState,
} from "@/collab/protocol";
import {
  applyEditDiff,
  COLLAB_DOC_SCHEMA_VERSION,
  docToEdit,
} from "@/collab/schema";
import type { PeerAccess } from "@/collab/transport";
import type { VideoEdit } from "@/studio/types";

/**
 * Loro bytes of a change made on top of `snapshot` under any Loro peer id,
 * without the checks of `CollabDocument`.
 */
export const changeOn = (
  snapshot: Uint8Array,
  loroPeerId: number,
  recipe: (edit: VideoEdit) => VideoEdit
): Uint8Array => {
  const doc = new LoroDoc();
  doc.import(snapshot);
  doc.setPeerId(loroPeerId);
  const version = doc.oplogVersion();
  const before = docToEdit(doc);
  applyEditDiff(doc, before, recipe(before));
  doc.commit();
  return doc.export({ mode: "update", from: version });
};

type HelloFields = Partial<Extract<CollabMessage, { type: "hello" }>>;

export const presenceMessage = (
  peerId: string,
  seq: number,
  state: Partial<PresenceState> = {}
): CollabMessage => ({
  type: "presence",
  peerId,
  user: { name: peerId, color: "#123456" },
  seq,
  state: { playheadMs: seq, selection: null, cursor: null, ...state },
});

export const joinStranger = (
  { clock, network }: { clock: ManualClock; network: InMemoryNetwork },
  id: string,
  access: PeerAccess = "editor"
) => {
  network.setAccess(id, access);
  const transport = network.createTransport(id);
  const received: CollabMessage[] = [];
  transport.onMessage((_from, bytes) => received.push(decodeMessage(bytes)));
  network.connect("host", id);
  return {
    id,
    received,
    /** Sends one message and lets the network settle. */
    say: (message: CollabMessage) => {
      transport.send("host", encodeMessage(message));
      clock.runAll();
    },
    /** Sends without waiting for delivery. */
    sendRaw: (bytes: Uint8Array) => transport.send("host", bytes),
    hello: (fields: HelloFields = {}) => {
      transport.send(
        "host",
        encodeMessage({
          type: "hello",
          protocol: COLLAB_PROTOCOL_VERSION,
          docSchema: COLLAB_DOC_SCHEMA_VERSION,
          role: "guest",
          user: { name: id, color: "#123456" },
          version: new LoroDoc().oplogVersion().encode(),
          ...fields,
        })
      );
      clock.runAll();
    },
    ofType: <T extends CollabMessage["type"]>(type: T) =>
      received.filter(
        (message): message is Extract<CollabMessage, { type: T }> =>
          message.type === type
      ),
  };
};
