import { expect, test } from "bun:test";
import {
  formatBytes,
  formatSeconds,
  type MediaFacts,
  targetProblems,
} from "@backstage/social/check";
import { countBytes, countText, findLinks } from "@backstage/social/count";
import {
  NETWORK_LIMITS,
  NETWORKS,
  type Network,
} from "@backstage/social/networks";

const LINK = "https://backstage.example/a/very/long/address/to/a/page";
const FAMILY = "👨‍👩‍👧‍👦";

const image: MediaFacts = {
  bytes: 400_000,
  height: 1080,
  kind: "image",
  seconds: null,
  width: 1920,
};
const video: MediaFacts = {
  bytes: 20_000_000,
  height: 1080,
  kind: "video",
  seconds: 60,
  width: 1920,
};

function problems(
  network: Network,
  text: string,
  media: MediaFacts | null = null,
  alt = ""
) {
  const limits = NETWORK_LIMITS[network];
  return targetProblems({ alt, limits, media, network, text });
}

test("each network counts in its own way", () => {
  expect(countText("bluesky", FAMILY)).toBe(1);
  expect(countText("x", FAMILY)).toBe(2);
  expect(countText("x", "日本")).toBe(4);
  expect(countText("linkedin", "日本")).toBe(2);
  expect(countText("x", LINK)).toBe(23);
  expect(countText("x", "see backstage.app now")).toBe(4 + 23 + 4);
  expect(countText("mastodon", `Look: ${LINK}.`)).toBe(6 + 23 + 1);
  expect(countText("mastodon", "hi @ann@social.example")).toBe(7);
  expect(countText("bluesky", LINK)).toBe(LINK.length);
  expect(countBytes("é")).toBe(2);
});

test("a link ends before the punctuation of its sentence", () => {
  expect(findLinks(`Go to ${LINK}, then rest.`)).toEqual([
    { index: 6, url: LINK },
  ]);
});

test("a caption may be as long as the network says, and no longer", () => {
  for (const network of NETWORKS) {
    const { characters } = NETWORK_LIMITS[network];
    expect(problems(network, "a".repeat(characters))).toEqual([]);
    expect(problems(network, "a".repeat(characters + 1))).toHaveLength(1);
  }
  expect(problems("x", "a".repeat(300))).toEqual([
    "X takes 280 characters. This caption has 300.",
  ]);
  expect(problems("bluesky", FAMILY.repeat(200))).toEqual([
    "This caption is too long for Bluesky. Use fewer emoji.",
  ]);
});

test("a post needs words or a file", () => {
  expect(problems("bluesky", "  ")).toHaveLength(1);
  expect(problems("bluesky", "", image)).toEqual([]);
});

test("pictures and videos stay within what a network takes", () => {
  expect(problems("bluesky", "Hi", { ...image, bytes: 2_100_000 })).toEqual([
    "Bluesky takes pictures up to 2 MB. This one is 2.1 MB.",
  ]);
  expect(
    problems("linkedin", "Hi", { ...image, height: 9000, width: 9000 })
  ).toHaveLength(1);
  expect(problems("x", "Hi", { ...video, seconds: 141 })).toEqual([
    "X takes videos up to 140 seconds. This one is 141 seconds.",
  ]);
  expect(problems("linkedin", "Hi", { ...video, seconds: 2 })).toEqual([
    "LinkedIn needs a video of 3 seconds or more.",
  ]);
  expect(problems("linkedin", "Hi", { ...video, bytes: 1000 })).toHaveLength(1);
  expect(problems("bluesky", "Hi", { ...video, seconds: 181 })).toEqual([
    "Bluesky takes videos up to 3 minutes. This one is 181 seconds.",
  ]);
  expect(problems("x", "Hi", image, "a".repeat(1001))).toHaveLength(1);
});

test("sizes and lengths read well", () => {
  expect(formatBytes(20)).toBe("1 KB");
  expect(formatBytes(75_000)).toBe("75 KB");
  expect(formatBytes(1_440_000)).toBe("1.4 MB");
  expect(formatSeconds(44.2)).toBe("45 seconds");
  expect(formatSeconds(1800)).toBe("30 minutes");
});
