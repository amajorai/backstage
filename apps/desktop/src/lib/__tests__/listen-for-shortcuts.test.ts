// When the keys of the Library, Archive and Trash work (#271): only with the
// page in front, nothing open above it and nobody typing.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listenForShortcuts } from "@/lib/listen-for-shortcuts";
import type { Shortcut } from "@/lib/shortcut-match";
import { useTabsStore } from "@/stores/use-tabs-store";

const HOME = "home";
const ATTRIBUTE = /^\[([a-z-]+)(?:="([^"]*)")?\]$/;

type Attributes = Record<string, string>;

/** What is in the page, as much of it as the rule reads. */
let layers: Attributes[] = [];
let hidden = false;

const matches = (attributes: Attributes, selector: string): boolean => {
  const [, name = "", value] = ATTRIBUTE.exec(selector) ?? [];
  return name in attributes && (value ?? attributes[name]) === attributes[name];
};

const fakeDocument = {
  querySelectorAll: (selectors: string) =>
    layers
      .filter((attributes) =>
        selectors.split(", ").some((selector) => matches(attributes, selector))
      )
      .map((attributes) => ({
        getAttribute: (name: string) => attributes[name] ?? null,
        getClientRects: () => (hidden ? [] : [{}]),
        hasAttribute: (name: string) => name in attributes,
      })),
};

const globals = globalThis as Record<string, unknown>;
const saved = { document: globals.document, window: globals.window };
let page = new EventTarget();
let ran: string[] = [];
let stop: () => void = () => undefined;

/** The keys of the library. */
const shortcuts: Shortcut[] = [
  { keys: ["/"], plain: true, run: () => ran.push("search") },
  { keys: ["Delete", "Backspace"], run: () => ran.push("trash") },
  { keys: ["d", "j"], mod: true, run: () => ran.push("duplicate") },
  { keys: ["b"], mod: true, run: () => ran.push("background") },
  { keys: ["a"], mod: true, run: () => ran.push("select all") },
  { keys: ["Escape"], run: () => ran.push("clear") },
];

const PRESSES: [key: string, ctrlKey: boolean, does: string][] = [
  ["/", false, "search"],
  ["Delete", false, "trash"],
  ["Backspace", false, "trash"],
  ["d", true, "duplicate"],
  ["b", true, "background"],
  ["a", true, "select all"],
  ["Escape", false, "clear"],
];
const EVERY_ACTION = PRESSES.map(([, , does]) => does);

/** Presses a key and tells whether the page took it from the browser. */
const press = (key: string, ctrlKey = false, target?: object): boolean => {
  const event = Object.assign(new Event("keydown", { cancelable: true }), {
    altKey: false,
    ctrlKey,
    key,
    metaKey: false,
    shiftKey: false,
  });
  Object.defineProperty(event, "target", { value: target ?? page });
  page.dispatchEvent(event);
  return event.defaultPrevented;
};

/** Presses every key; returns how many the page took. */
const pressAll = (target?: object): number =>
  PRESSES.filter(([key, ctrlKey]) => press(key, ctrlKey, target)).length;

beforeEach(() => {
  layers = [];
  hidden = false;
  ran = [];
  page = new EventTarget();
  globals.window = page;
  globals.document = fakeDocument;
  useTabsStore.setState({ activeTabId: HOME });
  stop = listenForShortcuts(shortcuts, HOME);
});

afterEach(() => {
  stop();
  globals.window = saved.window;
  globals.document = saved.document;
});

describe("the page in front with nothing open", () => {
  test("every key works", () => {
    expect(pressAll()).toBe(PRESSES.length);
    expect(ran).toEqual(EVERY_ACTION);
  });

  test("a page outside the workspace has no tab to wait for", () => {
    stop();
    stop = listenForShortcuts(shortcuts, null);
    pressAll();
    expect(ran).toEqual(EVERY_ACTION);
  });

  test("a list that is always there and a toast do not count as open", () => {
    layers = [{ role: "listbox" }, { role: "status" }];
    pressAll();
    expect(ran).toEqual(EVERY_ACTION);
  });

  test("no key works after the page is gone", () => {
    stop();
    pressAll();
    expect(ran).toEqual([]);
  });
});

describe("a layer is open", () => {
  const open: [name: string, attributes: Attributes][] = [
    ["dialog", { role: "dialog", "data-open": "" }],
    ["alert dialog", { role: "alertdialog", "data-open": "" }],
    ["drawer", { role: "dialog", "data-state": "open" }],
    ["menu", { role: "menu", "data-open": "" }],
    ["select list", { role: "listbox", "data-slot": "select-content" }],
    ["combobox list", { "data-slot": "combobox-content" }],
    ["picture viewer", { "data-slot": "lightbox-backdrop" }],
    ["layer without a role", { "data-app-layer": "" }],
  ];
  for (const [name, attributes] of open) {
    test(`${name}: it keeps its keys and the page does nothing`, () => {
      layers = [attributes];
      expect(pressAll()).toBe(0);
      expect(ran).toEqual([]);
    });
  }

  test("the Escape that closes a dialog leaves the selection", () => {
    layers = [{ role: "dialog", "data-open": "" }];
    const close = () => {
      layers = [];
      // The page renders before the press reaches it.
      stop();
      stop = listenForShortcuts(shortcuts, HOME);
    };
    // Runs after the window's capture phase, as the dialog's own handler does.
    page.addEventListener("keydown", close, { capture: true, once: true });
    press("Escape");
    expect(ran).toEqual([]);
    press("Escape");
    expect(ran).toEqual(["clear"]);
  });

  test("a dialog that fades out no longer blocks", () => {
    layers = [
      { role: "dialog", "data-closed": "" },
      { role: "dialog", "data-state": "closed" },
    ];
    pressAll();
    expect(ran).toEqual(EVERY_ACTION);
  });

  test("a dialog in a tab that is not on screen does not block", () => {
    layers = [{ role: "dialog", "data-open": "" }];
    hidden = true;
    pressAll();
    expect(ran).toEqual(EVERY_ACTION);
  });
});

test("only the split pane in front reacts", () => {
  useTabsStore.setState({ activeTabId: "archive" });
  expect(pressAll()).toBe(0);
  expect(ran).toEqual([]);
  useTabsStore.setState({ activeTabId: HOME });
  pressAll();
  expect(ran).toEqual(EVERY_ACTION);
});

test("typing in a field does nothing to the page", () => {
  for (const field of [
    { tagName: "INPUT" },
    { tagName: "TEXTAREA" },
    { tagName: "DIV", isContentEditable: true },
  ]) {
    expect(pressAll(field)).toBe(0);
  }
  expect(ran).toEqual([]);
});

test("the layers the rule finds by a mark still carry it", () => {
  const src = join(import.meta.dir, "..", "..");
  const ui = join(src, "../../../packages/ui/src/components/ui");
  const marks: [file: string, mark: string][] = [
    [join(ui, "select.tsx"), 'data-slot="select-content"'],
    [join(ui, "combobox.tsx"), 'data-slot="combobox-content"'],
    [
      join(src, "components/shared/media-lightbox.tsx"),
      'data-slot="lightbox-backdrop"',
    ],
    [join(src, "components/shared/ModalBackdrop.tsx"), "data-app-layer"],
    [join(src, "components/command-palette.tsx"), "data-app-layer"],
    [join(src, "App.tsx"), "data-app-layer"],
  ];
  for (const [file, mark] of marks) {
    expect(readFileSync(file, "utf8")).toContain(mark);
  }
});
