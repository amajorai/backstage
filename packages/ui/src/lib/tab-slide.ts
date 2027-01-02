/*
 * Tabs that slide on a phone. The content and the mark on the active tab
 * follow the finger, and a tap slides the same way. Places are measured, so
 * tabs may have any width and their bar may scroll to the side.
 *
 * At rest nothing is left on the page: no transform, no clip, no second pane.
 *
 * Markup:
 *   bar    position: relative. Holds the tabs, each with data-tab="<tab>",
 *          and the mark as a direct child (position: absolute). While things
 *          move the bar has data-sliding: show the mark then, and take the
 *          active tab's own background away. Tabs may wrap into more rows:
 *          the mark's CSS is for the first row, the rest is added as margin.
 *          A mark with data-fit also takes the top and height of its tab.
 *   frame  Given to attach(). On phones: touch-action: pan-y pinch-zoom, and
 *          negative side margins with equal padding, so a pane leaves at the
 *          edge of the screen or card. scroll-margin-top: what stays on screen
 *          above the content after a change from a scrolled page.
 *   track  The frame's only child.
 *   panes  Children of the track with data-pane="<tab>". Only the open one is
 *          on the page, and while it moves the one beside it.
 */

import {
  between,
  inView,
  markStyle,
  mix,
  movesSideways,
  onTop,
  type Place,
  placeOf,
  px,
} from "./tab-slide-places";

const MS = 320;
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
/** The sides of the screen belong to the phone's own Back gesture, in px. */
const EDGE = 24;
/** How far a finger moves before its direction is read, in px. */
const SLOP = 8;
/** From this speed a finger that lets go turns the page, in px per ms. */
const FLICK = 0.3;
/** The speed is measured over the last moves of the finger, in ms. */
const RECENT = 100;
/** A finger that stood still this long before it let go is no flick, in ms. */
const PAUSE = 80;
/** At the first and last tab the content moves this much less. */
const GIVE = 4;
/** What a slide sets on the mark. */
const MARK_STYLES = "left width top height margin-top transition".split(" ");

export interface TabSlideParts {
  /** Puts this tab's pane on the page beside the open one; null takes it off. */
  beside: (tab: string | null) => void;
  /** False where a finger on the content has other work; a tap still slides. */
  drag?: () => boolean;
  /** False from tablet width up: a tab then opens at once. */
  enabled: () => boolean;
  mark: () => HTMLElement | null;
  /** Opens `next` and keeps the pane of `old`, both before it returns. */
  open: (next: string, old: string | null) => void;
  tab: () => string;
  tabs: () => readonly string[];
}

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A finger on the content. */
interface Finger {
  /** The height of the open pane. */
  base: number;
  /** How far the content is moved. */
  moved: number;
  moving: boolean;
  /** The frame's own padding, which a pane's height does not have. */
  pad: number;
  recent: { at: number; x: number }[];
  /** How far the bar was scrolled before. */
  scrolled: number | null;
  start: number;
  x: number;
  y: number;
}

/** What the first moves of a finger are for; null when they do not say yet. */
function reads({ x, y }: Finger, at: Touch, fingers: number) {
  const across = Math.abs(at.clientX - x);
  const down = Math.abs(at.clientY - y);
  if (fingers > 1) {
    return "page";
  }
  if (Math.max(across, down) < SLOP) {
    return null;
  }
  return down > across ? "page" : "slide";
}

/** The last moves of a finger with this one; at least one before it. */
function lately({ recent }: Finger, at: number, x: number) {
  const late = recent.filter((each) => at - each.at < RECENT);
  return [...(late.length > 0 ? late : recent.slice(-1)), { at, x }];
}

/** Which way a finger threw the content when it let go; 0 for no throw. */
function thrown({ recent }: Finger, now: number) {
  const [first] = recent;
  const last = recent.at(-1) ?? first;
  const speed = (last.x - first.x) / Math.max(1, last.at - first.at);
  return now - last.at > PAUSE || Math.abs(speed) <= FLICK
    ? 0
    : Math.sign(speed);
}

export function createTabSlide(parts: TabSlideParts) {
  let frame: HTMLElement | null = null;
  let running: Animation[] = [];
  let lifted = false;
  /** The pane beside the open one while a finger moves it. */
  let next: string | null = null;

  const track = () => frame?.firstElementChild as HTMLElement;
  const width = () => frame?.clientWidth || 1;
  const pane = (tab: string) =>
    [...track().children].find(
      (el): el is HTMLElement => (el as HTMLElement).dataset.pane === tab
    );

  /** The tab on the side the content is moved away from. */
  function toward(x: number): string | undefined {
    const tabs = parts.tabs();
    return tabs[tabs.indexOf(parts.tab()) - Math.sign(x)];
  }

  /** Where the mark is while the content is moved by `x`. */
  function markAt(x: number): Place | null {
    const here = placeOf(parts.mark(), parts.tab());
    if (!here) {
      return null;
    }
    const share = Math.min(1, Math.abs(x) / width());
    const there = placeOf(parts.mark(), toward(x));
    if (there) {
      return between(here, there, share);
    }
    // Nothing on that side: the mark is pressed against the end of the bar.
    const less = here.width * share;
    return {
      ...here,
      left: here.left + (x < 0 ? less : 0),
      width: here.width - less,
    };
  }

  function park(tab: string, x: number, top: number) {
    const el = pane(tab);
    if (el) {
      el.inert = true;
      el.style.position = "absolute";
      el.style.left = px(x);
      el.style.top = px(top);
      el.style.width = "100%";
    }
  }

  /** A pane that stays on the page while it is closed stays out of reach. */
  function unpark(el: HTMLElement) {
    el.inert = el.dataset.pane !== parts.tab();
    for (const name of ["position", "left", "top", "width"]) {
      el.style.removeProperty(name);
    }
  }

  function lift() {
    lifted = true;
    const bar = parts.mark()?.parentElement;
    if (bar) {
      bar.dataset.sliding = "";
    }
    if (frame) {
      frame.style.overflow = "clip";
      track().style.position = "relative";
    }
  }

  /** Gives the tabs their own look back. */
  function dropBar() {
    dropMark();
    const bar = parts.mark()?.parentElement;
    if (bar) {
      delete bar.dataset.sliding;
    }
  }

  function dropMark() {
    const mark = parts.mark();
    for (const name of MARK_STYLES) {
      mark?.style.removeProperty(name);
    }
  }

  /** Ends a slide at once and leaves the page as it was before. */
  function tidy() {
    const old = running;
    running = [];
    lifted = false;
    next = null;
    for (const animation of old) {
      animation.cancel();
    }
    dropBar();
    if (!frame) {
      return;
    }
    frame.style.removeProperty("overflow");
    frame.style.removeProperty("height");
    const content = track();
    content.style.removeProperty("position");
    content.style.removeProperty("transform");
    for (const el of content.children) {
      unpark(el as HTMLElement);
    }
    parts.beside(null);
  }

  /** Slides from where the content, the mark and the height are to rest. */
  function settle(x: number, from: Place | null, height: number) {
    if (!frame) {
      return;
    }
    const mark = parts.mark();
    const timing = { duration: MS, easing: EASE };
    const { box } = onTop(frame);
    const scroll = box.scrollTop;
    track().style.removeProperty("transform");
    frame.style.removeProperty("height");
    dropMark();
    const end = frame.offsetHeight;
    const to = placeOf(parts.mark(), parts.tab());
    const main = track().animate(
      [{ transform: `translateX(${px(x)})` }, { transform: "translateX(0)" }],
      timing
    );
    running = [main];
    if (mark && from && to) {
      running.push(
        mark.animate([markStyle(mark, from), markStyle(mark, to)], timing)
      );
    }
    if (Math.abs(end - height) > 1) {
      running.push(
        frame.animate([{ height: px(height) }, { height: px(end) }], timing)
      );
    }
    // Measured without its height the page was shorter for a moment, which can
    // move it up. It is long again now.
    box.scrollTo({ behavior: "instant", top: scroll });
    const view = inView(parts.mark(), to);
    view?.box.scrollTo({ behavior: "smooth", left: view.left });
    main.onfinish = () => {
      if (running[0] === main) {
        tidy();
      }
    };
  }

  /** Opens `tab`. `x` is how far a finger has already moved the content. */
  function to(tab: string, x = 0) {
    const old = parts.tab();
    const tabs = parts.tabs();
    const step = Math.sign(tabs.indexOf(tab) - tabs.indexOf(old));
    if (tab === old) {
      return;
    }
    if (!(step && frame && parts.enabled())) {
      parts.open(tab, null);
      return;
    }
    if (still()) {
      parts.open(tab, null);
      const { box, top } = onTop(frame);
      box.scrollTo({ behavior: "instant", top: Math.min(box.scrollTop, top) });
      return;
    }
    if (!x) {
      tidy();
    }
    const from = markAt(x);
    const height = frame.offsetHeight;
    const was = frame.getBoundingClientRect().top;
    const { box, top } = onTop(frame);
    const scroll = Math.min(box.scrollTop, top);
    lift();
    // Keeps the page as long as it is while one pane takes the other's place.
    frame.style.height = px(height);
    parts.open(tab, old);
    if (parts.tab() !== tab) {
      // Turned down, such as by a question about unsaved changes.
      settle(x, from, height);
      return;
    }
    next = null;
    // The new pane starts on top. The old one keeps its place on the screen.
    box.scrollTo({ behavior: "instant", top: scroll });
    const opened = pane(tab);
    if (opened) {
      unpark(opened);
    }
    park(old, -step * width(), was - frame.getBoundingClientRect().top);
    settle(step * width() + x, from, height);
  }

  /** Whether a finger that lands here may move the content. */
  function takes(event: TouchEvent, touch: Touch, el: HTMLElement) {
    return (
      parts.enabled() &&
      parts.drag?.() !== false &&
      event.touches.length === 1 &&
      touch.clientX > EDGE &&
      touch.clientX < innerWidth - EDGE &&
      !movesSideways(event.target as Element, el)
    );
  }

  /** Moves the mark, and the bar when it scrolls, along with the content. */
  function moveBar(finger: Finger, share: number) {
    const mark = parts.mark();
    const at = markAt(finger.moved);
    if (mark && at) {
      Object.assign(mark.style, markStyle(mark, at), { transition: "none" });
    }
    const view = inView(mark, placeOf(mark, next ?? undefined));
    if (view) {
      finger.scrolled ??= view.box.scrollLeft;
      view.box.scrollTo({
        behavior: "instant",
        left: mix(finger.scrolled, view.left, share),
      });
    }
  }

  /** Puts the content where the finger is. */
  function follow(finger: Finger, el: HTMLElement, x: number) {
    const way = x - finger.start;
    const side = way ? (toward(way) ?? null) : next;
    if (side !== next) {
      next = side;
      parts.beside(side);
    }
    // At the first and the last tab it gives way a little.
    finger.moved = side ? way : way / GIVE;
    const share = Math.min(1, Math.abs(finger.moved) / width());
    if (side && way) {
      const { box, top } = onTop(el);
      park(side, -Math.sign(way) * width(), Math.max(0, box.scrollTop - top));
    }
    track().style.transform = `translateX(${px(finger.moved)})`;
    // A longer pane makes room for itself on the way in.
    const other = side ? pane(side) : undefined;
    const needs = other ? other.offsetTop + other.offsetHeight + finger.pad : 0;
    const height = Math.max(finger.base, mix(finger.base, needs, share));
    el.style.height = px(height);
    moveBar(finger, share);
  }

  /** The finger let go: on to the next tab, or back. */
  function letGo(finger: Finger, el: HTMLElement, now: number | null) {
    const { moved } = finger;
    const way = Math.sign(moved);
    const goal = way ? toward(moved) : undefined;
    const throws = now === null ? 0 : thrown(finger, now);
    const turns = throws ? throws === way : Math.abs(moved) > width() / 2;
    if (now !== null && goal !== undefined && turns) {
      to(goal, still() ? 0 : moved);
    } else if (!still()) {
      settle(moved, markAt(moved), el.offsetHeight);
    }
  }

  function onTouchStart(event: TouchEvent) {
    const [touch] = event.touches;
    if (!(frame && touch && takes(event, touch, frame))) {
      return;
    }
    const { clientX: x, clientY: y, identifier } = touch;
    const finger: Finger = {
      base: 0,
      moved: 0,
      moving: false,
      pad: 0,
      recent: [{ at: event.timeStamp, x }],
      scrolled: null,
      start: x,
      x,
      y,
    };
    const stop = new AbortController();
    const quiet = { passive: true, signal: stop.signal };
    const ours = (e: TouchEvent) =>
      [...e.touches].find((each) => each.identifier === identifier);

    const begin = (el: HTMLElement, at: number) => {
      finger.moving = true;
      // From where its direction was clear: a busy page gets few moves, and
      // the first may already be a whole flick.
      finger.start = x + Math.sign(at - x) * SLOP;
      if (!still()) {
        tidy();
        finger.base = el.offsetHeight;
        finger.pad = finger.base - track().offsetHeight;
        lift();
      }
    };

    const move = (e: TouchEvent) => {
      const point = ours(e);
      if (!(frame && point)) {
        stop.abort();
        return;
      }
      const use = finger.moving || reads(finger, point, e.touches.length);
      if (use === "page") {
        stop.abort();
      }
      if (!use || use === "page") {
        return;
      }
      const at = point.clientX;
      if (!finger.moving) {
        begin(frame, at);
      }
      finger.recent = lately(finger, e.timeStamp, at);
      if (still()) {
        finger.moved = at - finger.start;
      } else {
        follow(finger, frame, at);
      }
    };

    const end = (e: TouchEvent, done: boolean) => {
      // Another finger that lets go ends nothing.
      if (done && ours(e)) {
        return;
      }
      stop.abort();
      if (finger.moving && frame) {
        letGo(finger, frame, done ? e.timeStamp : null);
      }
    };

    // On the touched element: it still gets its events when it is replaced.
    const on = event.target as HTMLElement;
    on.addEventListener("touchmove", move, quiet);
    on.addEventListener("touchend", (e) => end(e, true), quiet);
    on.addEventListener("touchcancel", (e) => end(e, false), quiet);
    // A row that opens its menu on a hold takes the finger over this way.
    frame.addEventListener("touchcancel", (e) => end(e, false), quiet);
  }

  return {
    /** Gives the slide its frame; returns what takes it away again. */
    attach(el: HTMLElement) {
      frame = el;
      el.addEventListener("touchstart", onTouchStart, { passive: true });
      return () => {
        el.removeEventListener("touchstart", onTouchStart);
        for (const animation of running) {
          animation.onfinish = null;
          animation.cancel();
        }
        running = [];
        // The tabs can stay when their content goes in the middle of a slide.
        dropBar();
        lifted = false;
        next = null;
        frame = null;
      };
    },
    /** Scrolls the bar so the active tab is on it, such as after a reload. */
    show() {
      if (!lifted && parts.enabled()) {
        const view = inView(parts.mark(), placeOf(parts.mark(), parts.tab()));
        view?.box.scrollTo({ behavior: "instant", left: view.left });
      }
    },
    to: (tab: string) => to(tab),
  };
}
