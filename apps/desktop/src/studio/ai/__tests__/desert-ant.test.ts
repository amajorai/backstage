import { afterAll, describe, expect, mock, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  applyHostSettings,
  DESERT_ANT_APP_ID,
  desertAntKey,
  LITERT_WASM_FOLDER,
  litertWasmDir,
  loadUhm,
} from "@/studio/ai/engines/desert-ant";
import {
  LITERT_VERSION,
  LITERT_WASM_FILES,
  litertWasm,
  LITERT_WASM_FOLDER as PLUGIN_FOLDER,
} from "../../../../vite-litert-wasm";

const BUNDLE_IDENTIFIER = /^[a-z0-9]+(\.[a-z0-9-]+)+$/;
const KEY_ENV_NAME = /VITE_DESERT_ANT_KEY/g;
const LOGGING = /console\.|@\/lib\/logger|posthog|logToAxiom/;
const WEB_ADDRESS = /https?:\/\//;

const desktopRoot = resolve(import.meta.dir, "../../../..");
const readJson = (path: string): Record<string, unknown> =>
  JSON.parse(readFileSync(resolve(desktopRoot, path), "utf8"));

describe("Desert Ant host settings", () => {
  test("the app id is the Tauri bundle identifier", () => {
    const tauri = readJson("src-tauri/tauri.conf.json");
    expect(DESERT_ANT_APP_ID).toBe(tauri.identifier as string);
    expect(DESERT_ANT_APP_ID).toMatch(BUNDLE_IDENTIFIER);
  });

  test("a missing or blank key means no key", () => {
    expect(desertAntKey(undefined)).toBeUndefined();
    expect(desertAntKey("")).toBeUndefined();
    expect(desertAntKey("   ")).toBeUndefined();
    expect(desertAntKey(42)).toBeUndefined();
    expect(desertAntKey("  abc  ")).toBe("abc");
  });

  test("without a key only the app id is set", () => {
    const target: Record<string, unknown> = {};
    applyHostSettings(target, undefined);
    expect(target.__dalAppId).toBe(DESERT_ANT_APP_ID);
    expect("__dalApiKey" in target).toBe(false);
    expect("__dalDeviceId" in target).toBe(false);
  });

  test("the key is readable by the SDK but never listed or serialized", () => {
    const target: Record<string, unknown> = { other: 1 };
    applyHostSettings(target, "key-for-test");
    expect(target.__dalApiKey).toBe("key-for-test");
    expect(Object.keys(target)).toEqual(["other"]);
    expect(JSON.stringify(target)).toBe('{"other":1}');
    expect("__dalDeviceId" in target).toBe(false);
  });

  test("settings can be applied again (a second load)", () => {
    const target: Record<string, unknown> = {};
    applyHostSettings(target, "first");
    applyHostSettings(target, "second");
    expect(target.__dalApiKey).toBe("second");
  });
});

describe("LiteRT runtime folder", () => {
  test("is on the app's own origin, in every webview scheme", () => {
    expect(litertWasmDir("/", "http://tauri.localhost/index.html")).toBe(
      "http://tauri.localhost/litert-wasm/"
    );
    expect(litertWasmDir("/", "tauri://localhost/index.html")).toBe(
      "tauri://localhost/litert-wasm/"
    );
    expect(litertWasmDir("/", "http://localhost:1420/")).toBe(
      "http://localhost:1420/litert-wasm/"
    );
    expect(litertWasmDir("/app", "https://example.test/x/y.html")).toBe(
      "https://example.test/app/litert-wasm/"
    );
  });

  test("a base on another host is refused", () => {
    expect(() =>
      litertWasmDir(
        "https://cdn.jsdelivr.net/npm/@litertjs/core/",
        "http://tauri.localhost/index.html"
      )
    ).toThrow("from the app itself");
    expect(() =>
      litertWasmDir("//cdn.example.test/", "http://tauri.localhost/")
    ).toThrow("from the app itself");
  });

  test("the app and the build step use the same folder name", () => {
    expect(LITERT_WASM_FOLDER).toBe(PLUGIN_FOLDER);
  });

  test("the reviewed LiteRT version is the pinned dependency", () => {
    const manifest = readJson("package.json");
    const dependencies = manifest.dependencies as Record<string, string>;
    expect(dependencies["@litertjs/core"]).toBe(LITERT_VERSION);
  });
});

interface EmittedFile {
  fileName?: string;
  source?: Uint8Array | string;
}
interface TestablePlugin {
  configResolved: (config: { base: string }) => void;
  generateBundle: (this: { emitFile: (file: EmittedFile) => void }) => void;
}

describe("LiteRT build step", () => {
  const folders: string[] = [];
  const tempFolder = (prefix: string): string => {
    const folder = mkdtempSync(join(tmpdir(), prefix));
    folders.push(folder);
    return folder;
  };
  afterAll(() => {
    for (const folder of folders) {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  test("ships the runtime files the SDK can load", () => {
    const plugin = litertWasm(desktopRoot) as unknown as TestablePlugin;
    plugin.configResolved({ base: "/" });
    const emitted: EmittedFile[] = [];
    plugin.generateBundle.call({ emitFile: (file) => emitted.push(file) });
    expect(emitted.map((file) => file.fileName).sort()).toEqual(
      LITERT_WASM_FILES.map((name) => `litert-wasm/${name}`).sort()
    );
    for (const file of emitted) {
      expect(file.source?.length ?? 0).toBeGreaterThan(100_000);
    }
  });

  test("another LiteRT version stops the build", () => {
    const root = tempFolder("litert-version-");
    const packageDir = join(root, "node_modules/@litertjs/core");
    mkdirSync(packageDir, { recursive: true });
    writeFileSync(
      join(packageDir, "package.json"),
      JSON.stringify({ version: "2.7.0" })
    );
    const plugin = litertWasm(root) as unknown as TestablePlugin;
    expect(() => plugin.configResolved({ base: "/" })).toThrow(
      "reviewed version"
    );
  });

  test("a missing runtime file stops the build", () => {
    const root = tempFolder("litert-files-");
    const packageDir = join(root, "node_modules/@litertjs/core");
    mkdirSync(join(packageDir, "wasm"), { recursive: true });
    writeFileSync(
      join(packageDir, "package.json"),
      JSON.stringify({ version: LITERT_VERSION })
    );
    const plugin = litertWasm(root) as unknown as TestablePlugin;
    expect(() => plugin.configResolved({ base: "/" })).toThrow("is missing");
  });
});

describe("loading Uhm", () => {
  test("the SDK gets the app's own LiteRT folder and the app id before it loads", async () => {
    const seen: {
      options?: Record<string, unknown>;
      appIdAtLoad?: unknown;
      keyAtLoad?: boolean;
    } = {};
    mock.module("@desert-ant-labs/uhm", () => ({
      Uhm: {
        load: (options: Record<string, unknown>) => {
          seen.options = options;
          const host = globalThis as Record<string, unknown>;
          seen.appIdAtLoad = host.__dalAppId;
          seen.keyAtLoad = "__dalApiKey" in host;
          return Promise.resolve({ dispose: () => undefined });
        },
      },
    }));
    const host = globalThis as { location?: { href: string } };
    const before = host.location;
    host.location = { href: "http://tauri.localhost/index.html" };
    try {
      await loadUhm();
    } finally {
      host.location = before;
    }
    expect(seen.options?.litertWasmDir).toBe(
      "http://tauri.localhost/litert-wasm/"
    );
    expect(seen.appIdAtLoad).toBe(DESERT_ANT_APP_ID);
    // The key is set only when the build env has one.
    expect(seen.keyAtLoad).toBe(
      desertAntKey(process.env.VITE_DESERT_ANT_KEY) !== undefined
    );
    // The SDK chooses its own install id: we never name a device.
    expect(seen.options).not.toHaveProperty("deviceId");
    expect("__dalDeviceId" in globalThis).toBe(false);
  });
});

describe("Desert Ant source rules", () => {
  const source = readFileSync(
    resolve(desktopRoot, "src/studio/ai/engines/desert-ant.ts"),
    "utf8"
  );
  const code = source
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");

  test("the key is read from the build env in one place only", () => {
    expect(code.match(KEY_ENV_NAME)?.length).toBe(1);
  });

  test("nothing in the file logs or reports", () => {
    expect(code).not.toMatch(LOGGING);
  });

  test("no CDN address is in the file", () => {
    expect(code).not.toMatch(WEB_ADDRESS);
  });

  test("Hugging Face requests are routed through Rust before the SDK loads", () => {
    const route = code.indexOf("installHfFetchRoute(globalThis)");
    expect(route).toBeGreaterThan(-1);
    expect(route).toBeLessThan(
      code.indexOf('await import("@desert-ant-labs/uhm")')
    );
  });
});
