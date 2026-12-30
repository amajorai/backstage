import { describe, expect, test } from "bun:test";
import { loadOnce } from "@/lib/load-once";

describe("loadOnce", () => {
  test("loads one time, also when two ask at once", async () => {
    let loads = 0;
    const part = loadOnce(async () => {
      loads += 1;
      await Promise.resolve();
      return "dialog";
    });
    expect(part.current()).toBeNull();
    expect(await Promise.all([part.load(), part.load()])).toEqual([
      "dialog",
      "dialog",
    ]);
    expect(part.current()).toBe("dialog");
    await part.load();
    expect(loads).toBe(1);
  });

  test("a failed load is told to who asked and can be tried again", async () => {
    let loads = 0;
    const part = loadOnce(async () => {
      loads += 1;
      await Promise.resolve();
      if (loads === 1) {
        throw new Error("no connection");
      }
      return "dialog";
    });
    await expect(part.load()).rejects.toThrow("no connection");
    expect(part.current()).toBeNull();
    expect(await part.load()).toBe("dialog");
  });
});
