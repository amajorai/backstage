// Which clicks and taps close the picture viewer (titantf/titan#1518):
// only the ones on the empty area around the picture, and never the end of a
// drag or a pinch.
import { describe, expect, test } from "bun:test";

import {
  closesViewer,
  keepPress,
  startPress,
  type ViewerPointer,
} from "../outside-close";

/** Left, top, right, bottom. */
type Box = [number, number, number, number];

const NOWHERE: Box = [0, 0, 0, 0];

/** One element, as much of it as the check reads. */
function part(mark: string, parent: Element | null, box: Box = NOWHERE) {
  const [left, top, right, bottom] = box;
  const self = {
    closest: (selector: string): unknown =>
      selector === `[${mark}]` ? self : (parent?.closest(selector) ?? null),
    getBoundingClientRect: () => ({ bottom, left, right, top }),
    matches: (selector: string) => selector.split(", ").includes(`[${mark}]`),
  };
  return self as unknown as Element;
}

/**
 * A viewer of 1000 x 700 with its picture at 250 to 750 across. `marks` are
 * extra attributes on it, `media` those on the picture's box, `naturalWidth`
 * the width of the file that has loaded.
 */
function viewer({
  marks = [],
  media: mediaMarks = ["data-width"],
  naturalWidth = 500,
}: {
  marks?: string[];
  media?: string[];
  naturalWidth?: number;
} = {}) {
  const content = part("data-ramka-content", null);
  const slides = part("data-ramka-slides", content);
  const zoom = part("data-ramka-zoom", slides);
  const media = part("data-ramka-media", zoom);
  const caption = part("data-ramka-caption", content, [400, 620, 600, 640]);
  const counter = part("data-ramka-counter", content, [470, 645, 530, 665]);
  const previous = part("data-ramka-previous", content, [16, 330, 56, 370]);
  // Not shown at this width: it has no box.
  const next = part("data-ramka-next", content);
  const zoomOut = part("data-ramka-zoom-out", content, [860, 10, 900, 50]);
  const over = [caption, counter, previous, next, zoomOut];
  Object.assign(content, {
    hasAttribute: (name: string) => marks.includes(name),
    querySelectorAll: (selector: string) =>
      over.filter((element) => element.matches(selector)),
  });
  Object.assign(media, {
    hasAttribute: (name: string) => mediaMarks.includes(name),
    querySelector: () => ({ naturalWidth }),
  });
  return {
    close: part("data-ramka-close", content),
    content,
    image: part("src", media),
    previous,
    slides,
    zoom,
  };
}

type Viewer = ReturnType<typeof viewer>;

/** A pointer at `x`, `y` over `target`. */
const at = (
  { content }: Viewer,
  target: Element,
  x: number,
  y: number,
  more: Partial<ViewerPointer> = {}
): ViewerPointer => ({
  button: 0,
  clientX: x,
  clientY: y,
  currentTarget: content,
  isPrimary: true,
  target,
  ...more,
});

/** A plain click or tap: down, up, click. */
function click(view: Viewer, target: Element, x: number, y: number) {
  const event = at(view, target, x, y);
  return closesViewer(keepPress(startPress(event), event), 1);
}

describe("a click or tap on the viewer", () => {
  test("closes it beside, above and below the picture", () => {
    const view = viewer();
    expect(click(view, view.zoom, 120, 350)).toBe(true);
    expect(click(view, view.zoom, 500, 40)).toBe(true);
    expect(click(view, view.slides, 900, 690)).toBe(true);
  });

  test("on the picture does not close it", () => {
    const view = viewer();
    expect(click(view, view.image, 500, 350)).toBe(false);
  });

  test("on a button does not close it", () => {
    const view = viewer();
    expect(click(view, view.close, 960, 30)).toBe(false);
    expect(click(view, view.previous, 30, 350)).toBe(false);
  });

  test("on the caption, counter or a disabled button does not close it", () => {
    // All of them let the press through to the slide behind them.
    const view = viewer();
    expect(click(view, view.zoom, 410, 630)).toBe(false);
    expect(click(view, view.zoom, 500, 650)).toBe(false);
    expect(click(view, view.zoom, 30, 350)).toBe(false);
    expect(click(view, view.zoom, 880, 30)).toBe(false);
    // Just past the caption is empty again.
    expect(click(view, view.zoom, 390, 630)).toBe(true);
  });

  test("on the viewer itself is left to ramka, which closes it", () => {
    const view = viewer();
    expect(click(view, view.content, 120, 350)).toBe(false);
  });

  test("closes it anywhere while a picture of unknown size is blank", () => {
    const blank = viewer({ media: [], naturalWidth: 0 });
    expect(click(blank, blank.image, 500, 350)).toBe(true);
    const loaded = viewer({ media: [], naturalWidth: 500 });
    expect(click(loaded, loaded.image, 500, 350)).toBe(false);
    const preview = viewer({ media: ["data-placeholder"], naturalWidth: 0 });
    expect(click(preview, preview.image, 500, 350)).toBe(false);
    // Its size is known, so its box is where it will be.
    const sized = viewer({ naturalWidth: 0 });
    expect(click(sized, sized.image, 500, 350)).toBe(false);
  });
});

describe("the click after a gesture", () => {
  test("a hand that shakes a little still clicks", () => {
    const view = viewer();
    const press = startPress(at(view, view.zoom, 120, 350));
    const moved = keepPress(press, at(view, view.zoom, 126, 354));
    expect(closesViewer(moved, 1)).toBe(true);
  });

  test("a drag or swipe does not close, even back where it began", () => {
    const view = viewer();
    const press = startPress(at(view, view.zoom, 120, 350));
    const away = keepPress(press, at(view, view.zoom, 180, 350));
    const back = keepPress(away, at(view, view.zoom, 120, 350));
    expect(closesViewer(back, 1)).toBe(false);
  });

  test("a drag from the picture to the empty area does not close", () => {
    const view = viewer();
    const press = startPress(at(view, view.image, 700, 350));
    const out = keepPress(press, at(view, view.zoom, 900, 350));
    expect(closesViewer(out, 1)).toBe(false);
  });

  test("a second finger, or another mouse button, does not close", () => {
    const view = viewer();
    const second = { isPrimary: false };
    expect(startPress(at(view, view.zoom, 120, 350, second))).toBeNull();
    expect(startPress(at(view, view.zoom, 120, 350, { button: 2 }))).toBeNull();
  });

  test("a pull does not close, however short", () => {
    for (const mark of [
      "data-pulling",
      "data-pull-dismissing",
      "data-pull-snapping",
    ]) {
      const view = viewer({ marks: [mark] });
      expect(click(view, view.zoom, 120, 350)).toBe(false);
    }
  });

  test("the second half of a double click and a key do not close", () => {
    const view = viewer();
    const press = startPress(at(view, view.zoom, 120, 350));
    expect(closesViewer(press, 2)).toBe(false);
    expect(closesViewer(press, 0)).toBe(false);
  });
});
