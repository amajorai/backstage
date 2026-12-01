// Which peers a session talks to: those whose hello was accepted. Messages
// from a peer that arrive before its hello are held and handed back when it
// is accepted (a transport may reorder them); a peer of an incompatible
// version is ignored until it connects again.

import type { CollabMessage } from "@/collab/protocol";

export class PeerGate {
  /** Host: the guests; guest: the host. */
  private readonly acceptedPeers = new Set<string>();
  private readonly refused = new Set<string>();
  private readonly held = new Map<string, CollabMessage[]>();

  get accepted(): ReadonlySet<string> {
    return this.acceptedPeers;
  }

  isAccepted(peerId: string): boolean {
    return this.acceptedPeers.has(peerId);
  }

  isRefused(peerId: string): boolean {
    return this.refused.has(peerId);
  }

  /** Holds a message of a peer not accepted yet. Returns false if accepted. */
  hold(peerId: string, message: CollabMessage): boolean {
    if (this.acceptedPeers.has(peerId)) {
      return false;
    }
    const messages = this.held.get(peerId) ?? [];
    messages.push(message);
    this.held.set(peerId, messages);
    return true;
  }

  /**
   * Accepts a peer. Returns the messages it sent before its first hello (to
   * handle now), or an empty list when it was accepted already.
   */
  accept(peerId: string): CollabMessage[] {
    if (this.acceptedPeers.has(peerId)) {
      return [];
    }
    this.acceptedPeers.add(peerId);
    const messages = this.held.get(peerId) ?? [];
    this.held.delete(peerId);
    return messages;
  }

  /** The peer left or disconnected. */
  drop(peerId: string): void {
    this.acceptedPeers.delete(peerId);
    this.held.delete(peerId);
  }

  /** An incompatible peer: ignored from now on. */
  refuse(peerId: string): void {
    this.drop(peerId);
    this.refused.add(peerId);
  }

  /** A new connection is a new chance: an updated app may be compatible. */
  reconnected(peerId: string): void {
    this.refused.delete(peerId);
  }

  clear(): void {
    this.acceptedPeers.clear();
    this.held.clear();
  }
}
