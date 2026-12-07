import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

// bun's module mocks last for the whole run, and other test files replace
// `invoke` without passing calls on to Tauri's IPC. This mock does what the
// real `invoke` does, so the IPC fake below gets the calls whichever file ran
// before this one. `isTauri` stays the real one (it reads globalThis.isTauri).
type Invoke = (command: string, args?: unknown) => Promise<unknown>;
const globals = globalThis as Record<string, unknown>;
const ipc = (): Invoke =>
  (globals.window as { __TAURI_INTERNALS__: { invoke: Invoke } })
    .__TAURI_INTERNALS__.invoke;
const realCore = await import("@tauri-apps/api/core");
mock.module("@tauri-apps/api/core", () => ({
  ...realCore,
  invoke: (command: string, args: unknown = {}) => ipc()(command, args),
}));

const {
  FALLBACK_FONTS,
  loadSystemFonts,
  peekSystemFonts,
  reloadSystemFonts,
  resetSystemFontsForTests,
  sortFamilies,
} = await import("@/lib/system-fonts");

const SAVED_KEYS = ["window", "isTauri"];
const saved: Record<string, unknown> = {};

interface Page {
  commands: string[];
  queryLocalFonts: ReturnType<typeof mock>;
}

/** A page with a Tauri IPC answering `answer` and a `queryLocalFonts` spy. */
const installPage = (
  inTauri: boolean,
  answer: (command: string) => Promise<unknown>,
  localFonts: string[] = ["Browser Font"]
): Page => {
  const commands: string[] = [];
  const queryLocalFonts = mock(() =>
    Promise.resolve(localFonts.map((family) => ({ family })))
  );
  globals.window = {
    __TAURI_INTERNALS__: {
      invoke: (command: string) => {
        commands.push(command);
        return answer(command);
      },
    },
    queryLocalFonts,
  };
  globals.isTauri = inTauri;
  return { commands, queryLocalFonts };
};

beforeEach(() => {
  for (const key of SAVED_KEYS) {
    saved[key] = globals[key];
  }
  resetSystemFontsForTests();
});

afterEach(() => {
  for (const key of SAVED_KEYS) {
    if (saved[key] === undefined) {
      delete globals[key];
    } else {
      globals[key] = saved[key];
    }
  }
});

describe("sortFamilies", () => {
  test("one entry per family ignoring case, sorted ignoring case", () => {
    expect(
      sortFamilies([
        "Segoe UI",
        "arial",
        "Arial",
        " Bahnschrift ",
        "Segoe UI",
        "",
        "bahnschrift",
      ])
    ).toEqual(["Arial", "Bahnschrift", "Segoe UI"]);
  });
});

describe("in the desktop app", () => {
  test("asks Rust and never the browser's queryLocalFonts", async () => {
    const page = installPage(true, () => Promise.resolve(["Arial", "Inter"]));
    expect(await loadSystemFonts()).toEqual(["Arial", "Inter"]);
    expect(page.commands).toEqual(["list_system_fonts"]);
    expect(page.queryLocalFonts).not.toHaveBeenCalled();
  });

  test("reads once and shares the list", async () => {
    const page = installPage(true, () => Promise.resolve(["Arial"]));
    expect(peekSystemFonts()).toBeNull();
    await Promise.all([loadSystemFonts(), loadSystemFonts()]);
    await loadSystemFonts();
    expect(page.commands).toEqual(["list_system_fonts"]);
    expect(peekSystemFonts()).toEqual(["Arial"]);
  });

  test("a failed read gives the fallback list and is tried again", async () => {
    let fail = true;
    const page = installPage(true, () =>
      fail ? Promise.reject(new Error("no fonts")) : Promise.resolve(["Arial"])
    );
    expect(await loadSystemFonts()).toEqual(FALLBACK_FONTS);
    expect(page.queryLocalFonts).not.toHaveBeenCalled();
    fail = false;
    expect(await loadSystemFonts()).toEqual(["Arial"]);
    expect(page.commands).toEqual(["list_system_fonts", "list_system_fonts"]);
  });

  test("an empty answer gives the fallback list", async () => {
    installPage(true, () => Promise.resolve([]));
    expect(await loadSystemFonts()).toEqual(FALLBACK_FONTS);
  });

  test("refresh scans again and shares the new list", async () => {
    let answer = ["Arial"];
    const page = installPage(true, () => Promise.resolve(answer));
    await loadSystemFonts();
    answer = ["Arial", "New Font"];
    expect(await reloadSystemFonts()).toEqual(["Arial", "New Font"]);
    expect(await loadSystemFonts()).toEqual(["Arial", "New Font"]);
    expect(page.commands).toEqual([
      "list_system_fonts",
      "refresh_system_fonts",
    ]);
  });

  test("a failed refresh rejects and keeps the earlier list", async () => {
    let fail = false;
    installPage(true, () =>
      fail ? Promise.reject(new Error("no fonts")) : Promise.resolve(["Arial"])
    );
    await loadSystemFonts();
    fail = true;
    await expect(reloadSystemFonts()).rejects.toThrow("no fonts");
    expect(peekSystemFonts()).toEqual(["Arial"]);
  });
});

describe("outside the desktop app", () => {
  test("uses queryLocalFonts, family names deduplicated", async () => {
    const page = installPage(false, () => Promise.resolve([]), [
      "Georgia",
      "Arial",
      "Arial",
    ]);
    expect(await loadSystemFonts()).toEqual(["Arial", "Georgia"]);
    expect(page.commands).toEqual([]);
  });

  test("without queryLocalFonts gives the fallback list", async () => {
    installPage(false, () => Promise.resolve([]));
    (globals.window as Record<string, unknown>).queryLocalFonts = undefined;
    expect(await loadSystemFonts()).toEqual(FALLBACK_FONTS);
  });
});
