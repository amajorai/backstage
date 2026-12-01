// Test support: a host and guests of one shared document on an in-memory
// network, and the check that they all ended up with the same valid edit.

import {
  DURATION_MS,
  invariantErrors,
  sampleEdit,
} from "@/collab/__tests__/fixtures";
import { ManualClock } from "@/collab/clock";
import { CollabDocument } from "@/collab/document";
import { InMemoryNetwork } from "@/collab/memory-transport";
import { normalizeEdit } from "@/collab/normalize";
import { docToEdit } from "@/collab/schema";
import { CollabSession } from "@/collab/session";
import { deepEqual } from "@/studio/lib/history";

export const COLORS = ["#e11d48", "#2563eb", "#16a34a"];

export interface Peer {
  id: string;
  session: CollabSession;
  doc: CollabDocument;
}

/**
 * A host and guests on one in-memory network. Latency and jitter are on, so
 * messages overtake each other; the seed and the manual clock make every run
 * identical.
 */
export const createSession = (guestCount: number) => {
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
export const convergenceProblems = (peers: Peer[]): string[] => {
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
