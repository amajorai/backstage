// What a collaboration session takes and tells. Types only.

import type { Clock } from "@/collab/clock";
import type { CollabDocument } from "@/collab/document";
import type { RemotePeer } from "@/collab/presence";
import type { PeerIdentity, SessionRole } from "@/collab/protocol";
import type { Transport } from "@/collab/transport";

export type SessionStatus =
  /** Waiting for the host (guest) or for guests (host). */
  | "connecting"
  /** Handshake done: edits flow live. */
  | "connected"
  /** The host went away. Editing goes on locally and merges on return. */
  | "offline"
  /** The other side runs an incompatible version. See `error`. */
  | "rejected"
  | "closed";

export interface CollabSessionOptions {
  document: CollabDocument;
  transport: Transport;
  role: SessionRole;
  user: PeerIdentity;
  /** Guests: the host's peer id (from the invite ticket). */
  hostPeerId?: string;
  clock?: Clock;
  presenceIntervalMs?: number;
}

export type SessionEvent =
  | { type: "status"; status: SessionStatus }
  | { type: "peers"; peers: RemotePeer[] }
  | { type: "error"; error: Error; peerId: string | null };

export type SessionListener = (event: SessionEvent) => void;
