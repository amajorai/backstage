import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { gzipSync } from "node:zlib";

import { desktopStackReader, mapsAddress, systemOf } from "./desktop-maps";

// Generated 1:1 is 1:1, generated 1:11 is 3:5 of the source.
const MAP = {
  mappings: "AAAA,UAEI",
  names: [],
  sources: ["apps/desktop/src/a.ts"],
  version: 3,
};
const mapsFile = (version: string, more: object = {}) => ({
  format: 1,
  scripts: {
    "assets/a.js": gzipSync(JSON.stringify(MAP)).toString("base64"),
    "assets/bad.js": "not packed",
  },
  version,
  ...more,
});

const asked: string[] = [];
let answer: (address: string) => Response | Promise<Response>;
const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
  Object.assign(
    async (input: Parameters<typeof fetch>[0]) => {
      asked.push(String(input));
      return await answer(String(input));
    },
    { preconnect: globalThis.fetch.preconnect }
  )
);
const warnSpy = spyOn(console, "warn").mockImplementation(() => undefined);
beforeEach(() => {
  asked.length = 0;
  answer = () => Response.json(mapsFile("2.1.0"));
});
afterAll(() => {
  fetchSpy.mockRestore();
  warnSpy.mockRestore();
});

const WINDOWS = "Windows 10.0.26100 (x86_64)";
const LINE = "    at t (http://tauri.localhost/assets/a.js:1:14)";
const REPORT = { appVersion: "2.1.0", os: WINDOWS, stack: LINE };

describe("the address of the maps", () => {
  test("names the system as the release does", () => {
    for (const [os, system] of [
      [WINDOWS, "windows-x64"],
      ["macOS 15.1 (aarch64)", "macos-arm64"],
      ["macOS 13.6 (x86_64)", "macos-x64"],
      ["Ubuntu 24.04.1 LTS (x86_64)", "linux-x64"],
      [undefined, null],
    ] as const) {
      expect(systemOf(os)).toBe(system);
    }
    expect(mapsAddress("2.1.0-rc.1", WINDOWS)).toBe(
      "https://github.com/amajorai/backstage/releases/download/v2.1.0-rc.1/backstage-desktop-maps-windows-x64.json"
    );
  });

  test("exists only for a plain version that can have maps", () => {
    for (const version of ["2.0.25", "2.0.26", "2.1.0", "3.0.0"]) {
      expect(mapsAddress(version, WINDOWS)).not.toBeNull();
    }
    for (const version of [
      "2.0.24",
      "1.9.99",
      "0.0.0",
      "2.1",
      "2.1.0+a",
      "2.1.0-x",
      "2.1.0/../..",
      "2.1.0\n",
      "99999.0.0",
    ]) {
      expect(mapsAddress(version, WINDOWS)).toBeNull();
    }
  });
});

describe("readableDesktopStack", () => {
  test("names the source file and line in every stack form", async () => {
    const stack = [
      "Error: it broke",
      LINE,
      "    at https://tauri.localhost/assets/a.js:1:2",
      "t@tauri://localhost/assets/a.js:1:14",
      "@tauri://localhost/assets/a.js:1:2",
      "x@tauri://localhost/assets/bad.js:1:2",
      "x@tauri://localhost/assets/unknown.js:1:2",
      "x@https://example.com/assets/a.js:1:2",
    ].join("\n");
    const read = desktopStackReader();
    expect(await read({ ...REPORT, stack })).toBe(
      [
        "Error: it broke",
        "    at t (apps/desktop/src/a.ts:3:5)",
        "    at apps/desktop/src/a.ts:1:1",
        "t@apps/desktop/src/a.ts:3:5",
        "@apps/desktop/src/a.ts:1:1",
        "x@tauri://localhost/assets/bad.js:1:2",
        "x@tauri://localhost/assets/unknown.js:1:2",
        "x@https://example.com/assets/a.js:1:2",
      ].join("\n")
    );
    expect(asked).toHaveLength(1);
  });

  test("asks once for many reports, and not without a script to look up", async () => {
    const read = desktopStackReader();
    await read({ ...REPORT, stack: "src/studio/export.rs:40:9" });
    await read({ ...REPORT, stack: undefined });
    await read({ ...REPORT, appVersion: "2.0.1" });
    expect(asked).toHaveLength(0);
    const stacks = await Promise.all([read(REPORT), read(REPORT)]);
    stacks.push(await read(REPORT));
    expect(new Set(stacks)).toEqual(
      new Set(["    at t (apps/desktop/src/a.ts:3:5)"])
    );
    expect(asked).toHaveLength(1);
  });

  test("whatever goes wrong, the stack stays and nothing is asked twice", async () => {
    const wrong: (typeof answer)[] = [
      () => new Response("no", { status: 404 }),
      () => Promise.reject(new Error("timed out")),
      () => new Response("<html>"),
      () => Response.json(null),
      () => Response.json(mapsFile("2.1.1")),
      () => Response.json(mapsFile("2.1.0", { format: 2 })),
      () => Response.json(mapsFile("2.1.0", { scripts: null })),
    ];
    for (const one of wrong) {
      answer = one;
      asked.length = 0;
      const read = desktopStackReader();
      expect(await read(REPORT)).toBe(LINE);
      expect(await read(REPORT)).toBe(LINE);
      expect(asked).toHaveLength(1);
    }
  });

  test("stops reading a file that is too large", async () => {
    let sent = 0;
    answer = () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            sent += 1;
            controller.enqueue(new Uint8Array(4_000_000));
          },
        })
      );
    expect(await desktopStackReader()(REPORT)).toBe(LINE);
    expect(sent).toBeLessThan(20);
  });

  test("made up versions stop at a few downloads and leave a kept one", async () => {
    const read = desktopStackReader();
    await read(REPORT);
    answer = () => new Response("no", { status: 404 });
    for (let patch = 1; patch < 40; patch += 1) {
      await read({ ...REPORT, appVersion: `2.9.${patch}` });
    }
    expect(asked).toHaveLength(6);
    expect(await read(REPORT)).toContain("apps/desktop/src/a.ts:3:5");
    expect(asked).toHaveLength(6);
  });
});
