import { describe, expect, test } from "bun:test";
import { createDeviceLabel } from "@/lib/device-label";

const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0";
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const LINUX =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

/** The kind of system and a code: no room for the name of a computer. */
const LABEL = /^(Windows PC|Mac|Linux PC|Computer) [2-9B-Z]{4}$/;

describe("name of a computer on a license", () => {
  test.each([
    [WINDOWS, "Windows PC "],
    [MAC, "Mac "],
    [LINUX, "Linux PC "],
    ["Something else", "Computer "],
  ])("says the kind of system and a short code: %s", (userAgent, kind) => {
    const label = createDeviceLabel(userAgent);
    expect(label).toStartWith(kind);
    expect(label).toMatch(LABEL);
  });

  test("tells two computers of one kind apart", () => {
    const labels = Array.from({ length: 20 }, () => createDeviceLabel(MAC));
    expect(new Set(labels).size).toBeGreaterThan(1);
  });
});
