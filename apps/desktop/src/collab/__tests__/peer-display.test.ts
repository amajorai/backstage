import { describe, expect, test } from "bun:test";
import {
  MAX_PEER_NAME_LENGTH,
  PEER_COLORS,
  peerColors,
  peerInitials,
  peerName,
  presencePlayheadMs,
  textColorOn,
} from "@/collab/peer-display";
import type { PresenceState } from "@/collab/protocol";

const person = (peerId: string, color: string, name = peerId) => ({
  peerId,
  user: { name, color },
});

const presence = (playheadMs: unknown): PresenceState =>
  ({ playheadMs, selection: null, cursor: null }) as PresenceState;

describe("peer names and initials", () => {
  test("names are trimmed, single spaced and cut to the limit", () => {
    expect(peerName("  Ada   Lovelace ")).toBe("Ada Lovelace");
    expect(peerName("   ")).toBe("Guest");
    const long = peerName("x".repeat(100));
    expect(Array.from(long)).toHaveLength(MAX_PEER_NAME_LENGTH);
    expect(long.endsWith("…")).toBe(true);
  });

  test("initials are one or two letters", () => {
    expect(peerInitials("Ada Lovelace")).toBe("AL");
    expect(peerInitials("grace")).toBe("G");
    expect(peerInitials("Jean Luc Picard")).toBe("JL");
    expect(peerInitials("")).toBe("G");
    expect(peerInitials("Émile Zola")).toBe("ÉZ");
  });
});

describe("peer colours", () => {
  test("every person gets a colour of their own", () => {
    const colors = peerColors(person("me", "#3e63dd"), [
      person("a", "#3e63dd"),
      person("b", "#3E63DD"),
      person("c", "#30a46c"),
    ]);
    expect(colors.get("me")).toBe("#3e63dd");
    expect(colors.get("c")).toBe("#30a46c");
    expect(new Set(colors.values()).size).toBe(4);
  });

  test("a colour that is not a plain hex value is replaced from the palette", () => {
    const colors = peerColors(person("me", "#3e63dd"), [
      person("a", "url(https://example.com/x.png)"),
      person("b", "red; background: url(x)"),
      person("c", "#12345"),
    ]);
    for (const id of ["a", "b", "c"]) {
      expect(PEER_COLORS as readonly string[]).toContain(colors.get(id) ?? "");
    }
    expect(new Set(colors.values()).size).toBe(4);
  });

  test("the same roster gives the same colours on every render", () => {
    const peers = [person("a", "bad"), person("b", "bad")];
    expect(peerColors(person("me", "bad"), peers)).toEqual(
      peerColors(person("me", "bad"), peers)
    );
  });

  test("text on a peer colour is dark on light colours and light on dark ones", () => {
    expect(textColorOn("#ffffff")).toBe("#111111");
    expect(textColorOn("#fff")).toBe("#111111");
    expect(textColorOn("#000000")).toBe("#ffffff");
    expect(textColorOn("#3e63dd")).toBe("#ffffff");
  });
});

describe("remote playhead", () => {
  test("only a finite time is drawn, inside the video", () => {
    expect(presencePlayheadMs(null, 10_000)).toBeNull();
    expect(presencePlayheadMs(presence(null), 10_000)).toBeNull();
    expect(presencePlayheadMs(presence("500"), 10_000)).toBeNull();
    expect(presencePlayheadMs(presence(Number.NaN), 10_000)).toBeNull();
    expect(
      presencePlayheadMs(presence(Number.POSITIVE_INFINITY), 10_000)
    ).toBeNull();
    expect(presencePlayheadMs(presence(2500), 10_000)).toBe(2500);
    expect(presencePlayheadMs(presence(-40), 10_000)).toBe(0);
    expect(presencePlayheadMs(presence(99_999), 10_000)).toBe(10_000);
  });
});
