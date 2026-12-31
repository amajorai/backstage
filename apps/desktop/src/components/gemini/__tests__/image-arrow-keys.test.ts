// The arrow keys of the page that generates images (#310): they change the
// picture only with the page in front, nothing open above it and nobody typing.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { arrowKeysMoveLayers } from "@/components/editor/image-editor/arrow-keys";
import { imageArrowKeys } from "@/components/gemini/image-arrow-keys";
import { listenForShortcuts } from "@/lib/listen-for-shortcuts";
import { useTabsStore } from "@/stores/use-tabs-store";

const PAGE = "generate";
const globals = globalThis as Record<string, unknown>;
const saved = { document: globals.document, window: globals.window };
const openMenu = {
  getAttribute: () => null,
  getClientRects: () => [{}],
  hasAttribute: () => false,
};

let page = new EventTarget();
let isMenuOpen = false;
let viewing = 0;
let stop: () => void = () => undefined;

const showImages = (count: number, isTaken?: () => boolean): void => {
  stop();
  stop = listenForShortcuts(
    imageArrowKeys(
      count,
      (next) => {
        viewing = next(viewing);
      },
      isTaken
    ),
    PAGE
  );
};

/** Presses a key; true when the page took it from the browser. */
const press = (key: string, tagName = "BODY", altKey = false): boolean => {
  const event = Object.assign(new Event("keydown", { cancelable: true }), {
    altKey,
    ctrlKey: false,
    key,
    metaKey: false,
    shiftKey: false,
  });
  Object.defineProperty(event, "target", { value: { tagName } });
  page.dispatchEvent(event);
  return event.defaultPrevented;
};

beforeEach(() => {
  page = new EventTarget();
  isMenuOpen = false;
  viewing = 0;
  globals.window = page;
  globals.document = {
    querySelectorAll: () => (isMenuOpen ? [openMenu] : []),
  };
  useTabsStore.setState({ activeTabId: PAGE });
  showImages(3);
});

afterEach(() => {
  stop();
  globals.window = saved.window;
  globals.document = saved.document;
});

describe("arrow keys on the generated images", () => {
  test("walk forward and back and stop at both ends", () => {
    const seen = [
      "ArrowRight",
      "ArrowDown",
      "ArrowRight",
      "ArrowLeft",
      "ArrowUp",
      "ArrowUp",
    ].map((key) => {
      expect(press(key)).toBe(true);
      return viewing;
    });
    expect(seen).toEqual([1, 2, 2, 1, 0, 0]);
  });

  test("do nothing with one image", () => {
    showImages(1);
    expect(press("ArrowRight")).toBe(false);
    expect(viewing).toBe(0);
  });

  test("belong to a text field while the cursor is in it", () => {
    expect(press("ArrowRight", "INPUT")).toBe(false);
    expect(press("ArrowRight", "TEXTAREA")).toBe(false);
    expect(viewing).toBe(0);
  });

  test("belong to the menu that is open above the page", () => {
    isMenuOpen = true;
    expect(press("ArrowDown")).toBe(false);
    expect(viewing).toBe(0);
  });

  test("belong to the other half of a split view when it is in front", () => {
    useTabsStore.setState({ activeTabId: "other" });
    expect(press("ArrowRight")).toBe(false);
    expect(viewing).toBe(0);
  });

  test("move the selected layer beside an editor, and only that", () => {
    const editor: Parameters<typeof arrowKeysMoveLayers>[0] = {
      activeLayerIds: ["title"],
      activeTool: "select",
    };
    showImages(3, () => arrowKeysMoveLayers(editor));
    press("ArrowRight");
    expect(viewing).toBe(0);
    // Without a selection, or with another tool, no layer moves.
    editor.activeLayerIds = [];
    press("ArrowRight");
    expect(viewing).toBe(1);
    editor.activeLayerIds = ["title"];
    editor.activeTool = "brush";
    press("ArrowRight");
    expect(viewing).toBe(2);
  });

  test("leave a press with Alt to the app", () => {
    expect(press("ArrowRight", "BODY", true)).toBe(false);
    expect(viewing).toBe(0);
  });
});
