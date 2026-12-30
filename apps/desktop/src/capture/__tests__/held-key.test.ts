import { describe, expect, it } from "bun:test";
import { isHeldKey } from "@/capture/held-key";

const press = (key: string, timeStamp: number, repeat = false) =>
  isHeldKey({ key, repeat, timeStamp });

describe("isHeldKey", () => {
  it("tells a held key from a first press", () => {
    expect(press("Enter", 0)).toBe(false);
    expect(press("Enter", 500, true)).toBe(true);
    expect(press("Enter", 530, true)).toBe(true);
  });

  it("takes a later press whose last release was never heard", () => {
    expect(press("Enter", 10_000)).toBe(false);
    expect(press("Enter", 12_000, true)).toBe(false);
  });

  it("does not mix up two keys", () => {
    expect(press("Enter", 20_000)).toBe(false);
    expect(press("f", 20_100, true)).toBe(false);
  });
});
