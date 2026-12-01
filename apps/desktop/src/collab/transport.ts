// The only thing the session needs from the network: move bytes between
// peers and say who is connected. P1 implements it over iroh (Rust, QUIC)
// through Tauri commands and events; tests use `memory-transport.ts`.
//
// A transport delivers each message whole and at most once. It may reorder
// messages and lose the ones in flight when a peer disconnects; the session
// copes with both.

export type PeerConnectionEvent =
  | { type: "connected"; peerId: string }
  | { type: "disconnected"; peerId: string };

export interface Transport {
  /** This peer's network id (an iroh node id in P1). */
  readonly localPeerId: string;
  /** Peers currently connected to this one. */
  peers: () => string[];
  /** Sends one message. Messages to a peer that is not connected are dropped. */
  send: (peerId: string, bytes: Uint8Array) => void;
  /** Subscribes to incoming messages. Returns an unsubscribe function. */
  onMessage: (handler: (from: string, bytes: Uint8Array) => void) => () => void;
  /** Subscribes to connects and disconnects. Returns an unsubscribe function. */
  onPeer: (handler: (event: PeerConnectionEvent) => void) => () => void;
}
