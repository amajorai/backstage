/** Where things are and go to, for tabs that slide (tab-slide.ts). */

const SCROLLS = /auto|scroll/;

export interface Place {
  height: number;
  left: number;
  /** How far the row of this tab is below the first row. */
  row: number;
  top: number;
  width: number;
}

export const mix = (from: number, to: number, share: number) =>
  from + (to - from) * share;
export const px = (value: number) => `${value}px`;
/** The place between two tabs. */
export const between = (from: Place, to: Place, share: number): Place => ({
  height: mix(from.height, to.height, share),
  left: mix(from.left, to.left, share),
  row: mix(from.row, to.row, share),
  top: mix(from.top, to.top, share),
  width: mix(from.width, to.width, share),
});

/** The look of `mark` when it is at `place`. */
export const markStyle = (mark: HTMLElement, place: Place) => ({
  left: px(place.left),
  width: px(place.width),
  ...("fit" in mark.dataset
    ? { height: px(place.height), top: px(place.top) }
    : { marginTop: px(place.row) }),
});

/** Where a tab is on the screen, without a tilt it may have. */
function boxOf(el: HTMLElement) {
  const at = el.getBoundingClientRect();
  // A tilt makes the measured box larger, around the same middle.
  const real = (seen: number, own: number) =>
    Math.abs(seen - own) > 1 ? own : seen;
  const height = real(at.height, el.offsetHeight);
  const width = real(at.width, el.offsetWidth);
  return {
    height,
    left: at.left + (at.width - width) / 2,
    top: at.top + (at.height - height) / 2,
    width,
  };
}

/** Where a tab is inside its bar. */
export function placeOf(
  mark: HTMLElement | null,
  tab: string | undefined
): Place | null {
  const bar = mark?.parentElement;
  const first = bar?.querySelector<HTMLElement>("[data-tab]");
  const el =
    bar && tab !== undefined
      ? bar.querySelector<HTMLElement>(`[data-tab="${CSS.escape(tab)}"]`)
      : null;
  if (!(bar && first && el)) {
    return null;
  }
  const box = bar.getBoundingClientRect();
  const at = boxOf(el);
  return {
    height: at.height,
    left: at.left - box.left - bar.clientLeft + bar.scrollLeft,
    row: at.top - boxOf(first).top,
    top: at.top - box.top - bar.clientTop,
    width: at.width,
  };
}

/** What scrolls the bar to the side, and how far so `place` is in its middle. */
export function inView(mark: HTMLElement | null, place: Place | null) {
  const bar = mark?.parentElement;
  let box: Element | null | undefined = bar;
  while (
    box &&
    !(
      box.scrollWidth > box.clientWidth + 1 &&
      SCROLLS.test(getComputedStyle(box).overflowX)
    )
  ) {
    box = box.parentElement;
  }
  if (!(bar && box && place)) {
    return null;
  }
  const inset =
    box === bar
      ? 0
      : bar.getBoundingClientRect().left -
        box.getBoundingClientRect().left +
        box.scrollLeft;
  const left = inset + place.left + (place.width - box.clientWidth) / 2;
  const most = box.scrollWidth - box.clientWidth;
  return { box, left: Math.max(0, Math.min(most, left)) };
}

/** What scrolls the page, and how far it is when the content starts on top. */
export function onTop(frame: HTMLElement | null) {
  const root = document.scrollingElement ?? document.documentElement;
  let box = frame?.parentElement ?? root;
  while (
    box !== root &&
    box.parentElement &&
    !(
      box.scrollHeight > box.clientHeight + 1 &&
      SCROLLS.test(getComputedStyle(box).overflowY)
    )
  ) {
    box = box.parentElement;
  }
  if (!(frame && box)) {
    return { box: root, top: 0 };
  }
  const above = Number.parseFloat(getComputedStyle(frame).scrollMarginTop);
  const edge = box === root ? 0 : box.getBoundingClientRect().top;
  const top =
    frame.getBoundingClientRect().top - edge + box.scrollTop - (above || 0);
  return { box, top: Math.max(0, top) };
}
