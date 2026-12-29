// What a session says to the others: encodes messages and hands them to the
// transport. Decides nothing about who may do what (`session.ts` does).

import { CollabDocument } from "@/collab/document";
import { MAX_FRAME_BYTES } from "@/collab/limits";
import type { PeerGate } from "@/collab/peer-gate";
import {
  type CollabMessage,
  CollabProtocolError,
  encodeMessage,
  helloMessage,
  type PeerIdentity,
  type SessionRole,
} from "@/collab/protocol";
import type { Transport } from "@/collab/transport";

export interface SessionOutboxOptions {
  document: CollabDocument;
  transport: Transport;
  gate: PeerGate;
  role: SessionRole;
  user: PeerIdentity;
  onError: (error: unknown, peerId: string) => void;
}

export class SessionOutbox {
  private readonly options: SessionOutboxOptions;

  constructor(options: SessionOutboxOptions) {
    this.options = options;
  }

  send(peerId: string, message: CollabMessage): void {
    const frame = encodeMessage(message);
    if (frame.length > MAX_FRAME_BYTES) {
      this.options.onError(
        new CollabProtocolError("This project is too large to share"),
        peerId
      );
      return;
    }
    this.options.transport.send(peerId, frame);
  }

  /** Sends to every accepted peer, except the one it came from. */
  sendToAll(message: CollabMessage, exceptPeerId: string | null = null): void {
    for (const peerId of this.options.gate.accepted) {
      if (peerId !== exceptPeerId) {
        this.send(peerId, message);
      }
    }
  }

  sendHello(peerId: string): void {
    const { role, user, document } = this.options;
    this.send(peerId, helloMessage(role, user, document));
  }

  /** What a peer at `version` lacks: all of it for one that has nothing. */
  sendMissing(peerId: string, version: Uint8Array): void {
    const { document, transport } = this.options;
    this.send(
      peerId,
      CollabDocument.isEmptyVersion(version)
        ? { type: "snapshot", bytes: document.exportSince(null) }
        : {
            type: "update",
            origin: transport.localPeerId,
            bytes: document.exportSince(version),
          }
    );
  }

  /** Asks a peer for what this document lacks, a few times at most. */
  requestMissing(peerId: string): void {
    const { document, gate } = this.options;
    if (gate.mayAsk(peerId)) {
      this.send(peerId, {
        type: "snapshot-request",
        version: document.version(),
      });
    }
  }
}
