import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import {
  addSeedFile,
  copyFile,
  fetchSeedFileEarly,
  readFile,
  rename,
  sizeOf,
} from "../../../demo/runtime/vfs";

// The live demo's file system (demo/runtime/vfs.ts). It is tested here
// because the test run covers `src` only.
const realFetch = globalThis.fetch;
let asked: string[] = [];
let answer: () => Response = () => new Response("picture");

beforeEach(() => {
  asked = [];
  answer = () => new Response("picture");
  globalThis.fetch = ((url: string) => {
    asked.push(url);
    return Promise.resolve().then(answer);
  }) as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = realFetch;
});

const text = async (path: string) =>
  new TextDecoder().decode(await readFile(path));

describe("the demo's seed files", () => {
  test("a file fetched early is not downloaded again", async () => {
    addSeedFile("/early/preview.webp", "/seed/early.webp", 7);
    const early = fetchSeedFileEarly("/early/preview.webp");
    expect(await text("/early/preview.webp")).toBe("picture");
    await early;
    copyFile("/early/preview.webp", "/early/copy.webp");
    rename("/early/preview.webp", "/early/moved.webp");
    expect(await text("/early/copy.webp")).toBe("picture");
    expect(await text("/early/moved.webp")).toBe("picture");
    expect(sizeOf("/early/moved.webp")).toBe(7);
    expect(asked).toEqual(["/seed/early.webp"]);
  });

  test("an early download that failed is tried again on read", async () => {
    addSeedFile("/failed/preview.webp", "/seed/failed.webp", 7);
    answer = () => {
      throw new Error("no connection");
    };
    await fetchSeedFileEarly("/failed/preview.webp");
    answer = () => new Response("picture");
    expect(await text("/failed/preview.webp")).toBe("picture");
    expect(asked).toHaveLength(2);
  });

  test("a file the server does not have is reported as missing", async () => {
    addSeedFile("/gone/preview.webp", "/seed/gone.webp", 7);
    answer = () => new Response("", { status: 404 });
    await fetchSeedFileEarly("/gone/preview.webp");
    await expect(readFile("/gone/preview.webp")).rejects.toThrow(
      "No such file or directory"
    );
  });

  test("a file nobody fetched early is fetched when it is read", async () => {
    addSeedFile("/late/full.webp", "/seed/late.webp", 7);
    expect(asked).toEqual([]);
    expect(await text("/late/full.webp")).toBe("picture");
    expect(asked).toEqual(["/seed/late.webp"]);
  });
});
