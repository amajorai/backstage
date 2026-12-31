/**
 * The browser parts the app shell touches, for tests that run without a DOM:
 * `window.matchMedia` (OS colour scheme), `document.documentElement` (theme
 * class), `localStorage`, and a tiny `<img>` and `<canvas>` for the WebP
 * encoding in `lib/thumbnail-storage.ts`.
 *
 * The fake image takes its size from the data URL (`data:...;size=WxH,...`,
 * see `sourceImage`) and the "WebP" a canvas encodes holds the canvas size as
 * text ("WxH"), so a test can read back what was drawn and the fake <img> can
 * open it again.
 *
 * `installFakeBrowser()` sets the globals at once, because some modules read
 * them while they load, and puts the earlier globals back after the file.
 * Between those files `window` is the bare one of `setup.ts`.
 */
import { afterAll } from "bun:test";

const SIZE_IN_URL = /size=(\d+)x(\d+)/;
const SIZE_TEXT = /^(\d+)x(\d+)$/;

export interface FakeBrowser {
  /** Classes set on <html>. */
  htmlClasses: Set<string>;
  /** What `localStorage` holds. */
  storage: Map<string, string>;
  /** When true, `localStorage.setItem` throws, as a full or blocked storage. */
  storageThrows: boolean;
  /** Whether the OS prefers dark; `setSystemDark` also tells the listeners. */
  systemDark: boolean;
  setSystemDark(dark: boolean): void;
  /** When false, the canvas encodes PNG whatever type is asked for. */
  webpSupported: boolean;
  /** Empties storage and classes and turns every switch back to its default. */
  reset(): void;
}

/** A source image data URL of the given size. */
export const sourceImage = (width: number, height: number): string =>
  `data:image/png;size=${width}x${height};base64,AAAA`;

/** The text inside a data URL made by the fake canvas, such as "1920x480". */
export const decodeDataUrl = (dataUrl: string | null): string | null =>
  dataUrl ? atob(dataUrl.split(",")[1] ?? "") : null;

class FakeImage {
  height = 0;
  onerror: (() => void) | null = null;
  onload: (() => void) | null = null;
  width = 0;
  #src = "";
  get naturalHeight() {
    return this.height;
  }
  get naturalWidth() {
    return this.width;
  }
  get src() {
    return this.#src;
  }
  set src(url: string) {
    this.#src = url;
    const match =
      SIZE_IN_URL.exec(url) ?? SIZE_TEXT.exec(atob(url.split(",")[1] ?? ""));
    queueMicrotask(() => {
      if (!match) {
        this.onerror?.();
        return;
      }
      this.width = Number(match[1]);
      this.height = Number(match[2]);
      this.onload?.();
    });
  }
}

const GLOBAL_NAMES = ["Image", "document", "localStorage", "window"] as const;

/**
 * One OS colour scheme for the whole test run. Bun loads each module once per
 * run, so a module that subscribed to `matchMedia` while an earlier test file
 * was loading (use-app-settings-store) keeps that subscription: the scheme and
 * its listeners must outlive each install and follow the browser installed
 * last.
 */
let activeBrowser: FakeBrowser | null = null;
const schemeListeners: (() => void)[] = [];
export const systemColorScheme = {
  get matches() {
    return activeBrowser?.systemDark ?? false;
  },
  addEventListener: (_type: string, listener: () => void) => {
    schemeListeners.push(listener);
  },
};

export function installFakeBrowser(): FakeBrowser {
  const browser: FakeBrowser = {
    htmlClasses: new Set(),
    storage: new Map(),
    storageThrows: false,
    systemDark: false,
    webpSupported: true,
    setSystemDark: (dark) => {
      browser.systemDark = dark;
      for (const listener of schemeListeners) {
        listener();
      }
    },
    reset: () => {
      browser.htmlClasses.clear();
      browser.storage.clear();
      browser.storageThrows = false;
      browser.systemDark = false;
      browser.webpSupported = true;
    },
  };
  const createCanvas = () => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: () => undefined }),
      // Libraries that inject a <style> append to it
      appendChild: () => undefined,
      toDataURL: (type: string) =>
        browser.webpSupported
          ? `data:${type};base64,${btoa(`${canvas.width}x${canvas.height}`)}`
          : `data:image/png;base64,${btoa("png")}`,
    };
    return canvas;
  };
  const fakes: Record<(typeof GLOBAL_NAMES)[number], unknown> = {
    Image: FakeImage,
    window: { matchMedia: () => systemColorScheme },
    document: {
      createElement: createCanvas,
      createTextNode: (data: string) => ({ data }),
      head: { appendChild: () => undefined },
      // The toast store listens for the tab being hidden when it loads
      hidden: false,
      addEventListener: () => undefined,
      documentElement: {
        classList: {
          toggle: (name: string, on: boolean) => {
            if (on) {
              browser.htmlClasses.add(name);
            } else {
              browser.htmlClasses.delete(name);
            }
          },
        },
      },
    },
    localStorage: {
      getItem: (key: string) => browser.storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (browser.storageThrows) {
          throw new Error("QuotaExceededError");
        }
        browser.storage.set(key, value);
      },
      removeItem: (key: string) => {
        browser.storage.delete(key);
      },
    },
  };
  const globals = globalThis as Record<string, unknown>;
  const saved = new Map(GLOBAL_NAMES.map((name) => [name, globals[name]]));
  for (const name of GLOBAL_NAMES) {
    globals[name] = fakes[name];
  }
  const previousBrowser = activeBrowser;
  activeBrowser = browser;
  afterAll(() => {
    for (const name of GLOBAL_NAMES) {
      globals[name] = saved.get(name);
    }
    activeBrowser = previousBrowser;
  });
  return browser;
}
