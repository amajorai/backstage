// The only thing the session needs from the network: move bytes between
// peers, say who is connected, and say what each of them may do.
// `iroh-transport.ts` does it between computers (Rust, QUIC); tests use
// `memory-transport.ts`.
//
// A transport delivers each message whole and at most once. It may reorder
// messages and lose the ones in flight when a peer disconnects; the session
// copes with both.

export type PeerConnectionEvent =
  | { type: "connected"; peerId: string }
  | { type: "disconnected"; peerId: string };

/**
 * What a guest may do. It comes from the invite the guest used, as the host's
 * side of the transport knows it, never from what the guest says:
 * - editor: changes the project.
 * - commenter: sees everything live and may comment, changes nothing.
 * - viewer: sees everything live, changes nothing.
 */
export type PeerAccess = "editor" | "commenter" | "viewer";

export interface Transport {
  /** This peer's network id (an iroh endpoint id between computers). */
  readonly localPeerId: string;
  /** Peers currently connected to this one. */
  peers: () => string[];
  /**
   * What a peer may do; `localPeerId` asks for this app itself. A peer the
   * transport does not know is a viewer.
   */
  accessOf: (peerId: string) => PeerAccess;
  /** Sends one message. Messages to a peer that is not connected are dropped. */
  send: (peerId: string, bytes: Uint8Array) => void;
  /** Subscribes to incoming messages. Returns an unsubscribe function. */
  onMessage: (handler: (from: string, bytes: Uint8Array) => void) => () => void;
  /** Subscribes to connects and disconnects. Returns an unsubscribe function. */
  onPeer: (handler: (event: PeerConnectionEvent) => void) => () => void;
}
