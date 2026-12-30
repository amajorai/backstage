import { afterEach, describe, expect, test } from "bun:test";
import type { Layer } from "@/stores/use-editor-store";
import { installFakeBrowser } from "@/test-support/fake-browser";

const browser = installFakeBrowser();
const KEY = "backstage:clipboard:v1";

type ClipboardModule = typeof import("@/stores/layer-clipboard");

/**
 * The clipboard module keeps the copied layers in module state, and bun
 * shares modules between test files. Each test loads its own copy (a new
 * query string is a new module), as a fresh app session would.
 */
let session = 0;
const newSession = async (): Promise<ClipboardModule> => {
  session += 1;
  const specifier = `@/stores/layer-clipboard?session=${session}`;
  return (await import(specifier)) as ClipboardModule;
};

const layer = (id: string) =>
  ({
    id,
    type: "text",
    name: id,
    x: 0,
    y: 0,
    width: 10,
    height: 10,
  }) as unknown as Layer;

afterEach(() => {
  browser.reset();
});

describe("layer clipboard", () => {
  test("nothing copied yet means nothing to paste", async () => {
    const clipboard = await newSession();
    expect(clipboard.currentClipboard()).toEqual([]);
    expect(clipboard.hasLayerClipboard()).toBe(false);
  });

  test("copied layers are shared and kept for the next session", async () => {
    const clipboard = await newSession();
    clipboard.setLayerClipboard([layer("a"), layer("b")]);

    expect(clipboard.hasLayerClipboard()).toBe(true);
    expect(clipboard.currentClipboard().map((l) => l.id)).toEqual(["a", "b"]);
    expect(JSON.parse(browser.storage.get(KEY) ?? "[]")).toHaveLength(2);

    const nextSession = await newSession();
    expect(nextSession.currentClipboard().map((l) => l.id)).toEqual(["a", "b"]);
  });

  test("regression: a copy replaces a picture on the system clipboard", async () => {
    const clipboard = await newSession();
    const written: string[] = [];
    const before = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          written.push(text);
          return Promise.reject(new Error("not allowed"));
        },
      },
    });
    try {
      clipboard.setLayerClipboard([layer("<svg"), layer("b")]);
    } finally {
      if (before) {
        Object.defineProperty(navigator, "clipboard", before);
      } else {
        Reflect.deleteProperty(navigator, "clipboard");
      }
    }

    // Never starts like an SVG, which a paste would take as a picture
    expect(written).toEqual(["Backstage layers: <svg, b"]);
    expect(clipboard.hasLayerClipboard()).toBe(true);
  });

  test("a full storage still copies for this session", async () => {
    const clipboard = await newSession();
    browser.storageThrows = true;

    clipboard.setLayerClipboard([layer("a")]);

    expect(clipboard.hasLayerClipboard()).toBe(true);
    expect(browser.storage.has(KEY)).toBe(false);
  });

  test("a damaged stored clipboard reads as empty", async () => {
    browser.storage.set(KEY, "{ not json");
    const clipboard = await newSession();
    expect(clipboard.currentClipboard()).toEqual([]);
  });
});
