// How the people of a session look in the editor: a name, initials and one
// colour each (avatar and timeline playhead share it). Names and colours come
// from other peers over the network, so everything here treats them as
// untrusted text: a colour that is not a plain hex value is replaced, a name
// is trimmed and shortened, and only finite playhead times are shown.

import type { PeerIdentity, PresenceState } from "@/collab/protocol";

/** Colours given to peers, distinct from each other and from the red playhead. */
export const PEER_COLORS = [
  "#3e63dd",
  "#30a46c",
  "#8e4ec6",
  "#f76b15",
  "#12a594",
  "#d6409f",
  "#0090ff",
  "#978365",
] as const;

/** Longest name shown (characters); longer names are cut. */
export const MAX_PEER_NAME_LENGTH = 32;

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const HASH_MODULUS = 2_147_483_647;

/** A small stable hash of a peer id, to pick its colour. */
const hashOf = (text: string): number => {
  let hash = 7;
  for (let index = 0; index < text.length; index++) {
    hash = (hash * 31 + text.charCodeAt(index)) % HASH_MODULUS;
  }
  return hash;
};

/** The name to show: trimmed, single spaced, at most 32 characters. */
export const peerName = (name: string): string => {
  const clean = Array.from(name.replace(/\s+/g, " ").trim());
  if (clean.length === 0) {
    return "Guest";
  }
  return clean.length > MAX_PEER_NAME_LENGTH
    ? `${clean.slice(0, MAX_PEER_NAME_LENGTH - 1).join("")}…`
    : clean.join("");
};

/** One or two letters for an avatar: "Ada Lovelace" is "AL", "grace" is "G". */
export const peerInitials = (name: string): string => {
  const words = peerName(name).split(" ").filter(Boolean);
  const letters = words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("");
  return letters.toLocaleUpperCase();
};

/** Text colour that reads on `hex` (a colour from `peerColors`). */
export const textColorOn = (hex: string): string => {
  const digits =
    hex.length === 4
      ? Array.from(hex.slice(1), (digit) => digit + digit).join("")
      : hex.slice(1);
  const channel = (offset: number): number => {
    const value = Number.parseInt(digits.slice(offset, offset + 2), 16) / 255;
    return value <= 0.039_28 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  return luminance > 0.4 ? "#111111" : "#ffffff";
};

/** A peer as `peerColors` needs it. */
export interface ColoredPeer {
  peerId: string;
  user: PeerIdentity;
}

/**
 * One colour per person: this user keeps theirs, every other peer gets its
 * own colour when it is a hex value nobody before it has, and otherwise the
 * first free palette colour after the one its peer id points at. `peers` in
 * the order of the session's roster (by peer id), so every render agrees.
 */
export const peerColors = (
  self: ColoredPeer,
  peers: readonly ColoredPeer[]
): Map<string, string> => {
  const taken = new Set<string>();
  const result = new Map<string, string>();
  const pick = (peer: ColoredPeer): string => {
    const own = peer.user.color.toLowerCase();
    if (HEX_COLOR.test(own) && !taken.has(own)) {
      return own;
    }
    const start = hashOf(peer.peerId) % PEER_COLORS.length;
    for (let step = 0; step < PEER_COLORS.length; step++) {
      const color = PEER_COLORS[(start + step) % PEER_COLORS.length];
      if (!taken.has(color)) {
        return color;
      }
    }
    // More people than colours: they share, still in a stable way.
    return PEER_COLORS[start];
  };
  for (const peer of [self, ...peers]) {
    const color = pick(peer);
    taken.add(color);
    result.set(peer.peerId, color);
  }
  return result;
};

/**
 * Where to draw a peer's playhead (output ms), or null when it has none or
 * sent something that is not a time. Clamped to the video.
 */
export const presencePlayheadMs = (
  presence: PresenceState | null,
  durationMs: number
): number | null => {
  const value: unknown = presence?.playheadMs;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return Math.min(Math.max(0, value), Math.max(0, durationMs));
};
