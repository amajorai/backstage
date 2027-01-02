import { describe, expect, test } from "bun:test";
import {
  actionCommands,
  navigationCommands,
  type PaletteActions,
  type PalettePage,
  themeCommands,
} from "@/components/command-palette/palette-commands";
import type { AppTheme } from "@/stores/use-app-settings-store";

const NEW_RECORDING_KEYS = /^(Ctrl|Cmd)\+Shift\+R$/;

/** Records every callback the palette runs, and every run wrapper call. */
const harness = (optional: Partial<PaletteActions> = {}) => {
  const log: string[] = [];
  const actions: PaletteActions = {
    onPageChange: (page: PalettePage) => log.push(`page:${page}`),
    onNewProject: () => log.push("new-project"),
    onNewFolder: () => log.push("new-folder"),
    onAddVideo: () => log.push("add-video"),
    onAiGenerate: () => log.push("ai-generate"),
    ...optional,
  };
  const run = (fn: () => void) => {
    log.push("run");
    fn();
  };
  return { actions, log, run };
};

describe("navigationCommands", () => {
  test("one row per page, each going to its page through run", () => {
    const { actions, log, run } = harness();
    const rows = navigationCommands(actions, run);
    expect(rows.map((r) => r.value)).toEqual([
      "go-gallery",
      "go-explore",
      "go-ai-generate",
      "go-styles",
      "go-trash",
      "go-archive",
      "go-settings",
    ]);
    rows.find((r) => r.value === "go-trash")?.onSelect();
    expect(log).toEqual(["run", "page:trash"]);
  });

  test("rows carry no page field of their own", () => {
    const { actions, run } = harness();
    for (const row of navigationCommands(actions, run)) {
      expect("page" in row).toBe(false);
      expect(row.label.length).toBeGreaterThan(0);
    }
  });
});

describe("actionCommands", () => {
  test("optional actions are left out when the app does not offer them", () => {
    const { actions, run } = harness();
    expect(actionCommands(actions, run).map((r) => r.value)).toEqual([
      "new-project",
      "new-folder",
      "ai-generate-action",
      "add-video",
    ]);
  });

  test("recording and import appear first when offered", () => {
    const { actions, log, run } = harness({
      onNewRecording: () => log.push("record"),
      onImportVideo: () => log.push("import"),
    });
    const rows = actionCommands(actions, run);
    expect(rows.map((r) => r.value).slice(0, 2)).toEqual([
      "new-recording",
      "import-video",
    ]);
    rows[0]?.onSelect();
    rows[1]?.onSelect();
    expect(log).toEqual(["run", "record", "run", "import"]);
  });

  test("only New Recording shows a shortcut, the recorder's own", () => {
    const { actions, run } = harness({ onNewRecording: () => undefined });
    const rows = actionCommands(actions, run);
    const recording = rows.find((r) => r.value === "new-recording");
    expect(recording?.shortcut).toMatch(NEW_RECORDING_KEYS);
    for (const row of rows.filter((r) => r.value !== "new-recording")) {
      expect(row.shortcut).toBeUndefined();
    }
  });

  test("rows do not leak the handler name", () => {
    const { actions, run } = harness();
    for (const row of actionCommands(actions, run)) {
      expect("handler" in row).toBe(false);
    }
  });
});

describe("themeCommands", () => {
  test("light, dark and system, each switching straight away", () => {
    const switched: AppTheme[] = [];
    const rows = themeCommands((theme) => switched.push(theme));
    expect(rows.map((r) => r.value)).toEqual([
      "theme-light",
      "theme-dark",
      "theme-system",
    ]);
    for (const row of rows) {
      row.onSelect();
    }
    expect(switched).toEqual(["light", "dark", "system"]);
  });
});
