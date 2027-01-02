import { type DrawerSize, keyboardRoom, pullEnd } from "./drawer-steps";

/*
 * The two heights of a bottom drawer on a phone, for any element: the React
 * drawers of this package and the panels of the docs site.
 *
 * The drawer opens at about half the screen. A pull on it, or on a list in it
 * that is at its top, makes it taller, smaller again and then closes it. The
 * styles read `data-drawer-size` ("half" or "full") and two lengths that this
 * sets: `--drawer-keyboard`, what the phone keyboard hides at the foot, and
 * `--drawer-above`, what is out of view at the top. The height itself stays
 * with the styles, so a drawer that fits at half height keeps its own height.
 *
 * A button in the drawer marked `data-drawer-handle` changes the height by a
 * tap. When the drawer cannot grow, the handle is a plain bar.
 */

const SETTLE = { duration: 320, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };
/** Moves up to this, in px, do not say yet where the finger goes. */
const SLOP = 3;
/** How long the speed of the finger looks back, in ms. */
const LOOK_BACK = 80;
/** A closed drawer that is still there after this, in ms, was kept open. */
const KEPT_OPEN = 120;
/** How long the content has to be still before it is measured, in ms. */
const MEASURE_REST = 120;
/** The room kept between a field and the edge of its list, in px. */
const FIELD_ROOM = 12;

/** These take the finger for themselves. */
const OWN_TOUCH =
  "[data-vaul-no-drag], input[type='range'], [role='slider'], canvas, select";
const TYPED =
  "textarea, [contenteditable='true'], [contenteditable=''], input:not([type='button'], [type='checkbox'], [type='color'], [type='file'], [type='hidden'], [type='image'], [type='radio'], [type='range'], [type='reset'], [type='submit'])";
const SCROLLS = /auto|scroll/;
/** These pull the drawer also when the list under them is not at its top. */
const PULLS = "[data-drawer-handle], [data-slot='drawer-header']";

interface Options {
  /** Closes the drawer. The owner may keep it open; it then comes back up. */
  close: () => void;
  /** False while the element is not a bottom drawer, as on a wide window. */
  enabled?: () => boolean;
}

interface Drag {
  full: number;
  half: number;
  /** The last positions of the finger, newest last. */
  path: { at: number; y: number }[];
  seen: number;
  start: number;
  y: number;
}

interface Press {
  drag: Drag | null;
  target: Element;
  x: number;
  y: number;
}

const isStill = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The element and what it sits in, up to and with the drawer. */
function chain(target: Element, drawer: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  let at: Element | null = target;
  while (at) {
    if (at instanceof HTMLElement) {
      found.push(at);
    }
    if (at === drawer) {
      break;
    }
    at = at.parentElement;
  }
  return found;
}

const isScroller = (element: HTMLElement) =>
  element.scrollHeight > element.clientHeight + 1 &&
  SCROLLS.test(getComputedStyle(element).overflowY);

/** Scrolls the list a field is in, and nothing else, until it is in view. */
function showField(field: HTMLElement, drawer: HTMLElement) {
  const list = chain(field, drawer).find(
    (element) => element !== field && isScroller(element)
  );
  if (!list) {
    return;
  }
  const room = list.getBoundingClientRect();
  const box = field.getBoundingClientRect();
  const edge = (slot: string) =>
    list.querySelector(`[data-slot='drawer-${slot}']`)?.getBoundingClientRect()
      .height ?? 0;
  const top = room.top + edge("header") + FIELD_ROOM;
  const bottom = room.bottom - edge("footer") - FIELD_ROOM;
  if (box.top < top) {
    list.scrollTop -= top - box.top;
  } else if (box.bottom > bottom) {
    list.scrollTop += Math.min(box.bottom - bottom, box.top - top);
  }
}

/** Gives `drawer` its two heights. Returns what takes them away again. */
export function attachDrawerTouch(
  drawer: HTMLElement,
  { close, enabled = () => true }: Options
): () => void {
  const stop = new AbortController();
  const { signal } = stop;
  const handle = drawer.querySelector<HTMLElement>("[data-drawer-handle]");
  let press: Press | null = null;
  let settling: Animation | null = null;
  let measuring = 0;
  let keptOpen = 0;
  /** The mouse pulled the handle: the click that follows is no tap. */
  let pulled = false;

  const size = (): DrawerSize =>
    drawer.dataset.drawerSize === "full" ? "full" : "half";
  const isOpen = () => drawer.dataset.state !== "closed";

  /** Lets the styles say the height again. */
  function letGo() {
    settling?.cancel();
    settling = null;
    drawer.style.height = "";
    drawer.style.maxHeight = "";
    drawer.style.translate = "";
  }

  /** How tall the drawer is at each of its two heights. */
  function measure(): { full: number; half: number } {
    const { height, maxHeight } = drawer.style;
    const was = size();
    // A list that is shorter for a moment loses its place.
    const places = Array.from(drawer.querySelectorAll("*"))
      .filter((element) => element.scrollTop > 0)
      .map((element) => ({ element, top: element.scrollTop }));
    drawer.style.height = "";
    drawer.style.maxHeight = "";
    drawer.dataset.drawerSize = "half";
    const half = drawer.offsetHeight;
    drawer.dataset.drawerSize = "full";
    const full = Math.max(half, drawer.offsetHeight);
    drawer.dataset.drawerSize = was;
    drawer.style.height = height;
    drawer.style.maxHeight = maxHeight;
    for (const { element, top } of places) {
      element.scrollTop = top;
    }
    return { full: full > half + 1 ? full : half, half };
  }

  /** Says on the handle what a tap does, or makes it a plain bar. */
  function nameHandle(grows: boolean) {
    if (!handle) {
      return;
    }
    handle.toggleAttribute("data-grows", grows);
    if (!grows) {
      handle.setAttribute("aria-hidden", "true");
      handle.removeAttribute("aria-label");
      handle.removeAttribute("aria-expanded");
      handle.tabIndex = -1;
      return;
    }
    const full = size() === "full";
    handle.removeAttribute("aria-hidden");
    handle.setAttribute("aria-label", full ? "Make smaller" : "Make taller");
    handle.setAttribute("aria-expanded", String(full));
    handle.tabIndex = 0;
  }

  function look() {
    if (press || settling || !isOpen() || !enabled()) {
      return;
    }
    const { full, half } = measure();
    nameHandle(full > half);
  }

  function lookSoon() {
    clearTimeout(measuring);
    measuring = window.setTimeout(look, MEASURE_REST);
  }

  /** Moves the drawer from where it is to one of its heights. */
  function settle(next: DrawerSize) {
    const from = drawer.getBoundingClientRect().height;
    const shift = Number.parseFloat(drawer.style.translate.split(" ")[1]) || 0;
    letGo();
    const changed = size() !== next;
    drawer.dataset.drawerSize = next;
    const to = drawer.getBoundingClientRect().height;
    if (changed) {
      navigator.vibrate?.(8);
    }
    lookSoon();
    if (isStill() || (Math.abs(from - to) < 1 && shift < 1)) {
      return;
    }
    const step = (height: number, down: number) => ({
      height: `${height}px`,
      maxHeight: `${height}px`,
      translate: `0 ${down}px`,
    });
    const move = drawer.animate([step(from, shift), step(to, 0)], SETTLE);
    settling = move;
    move.onfinish = () => {
      if (settling === move) {
        settling = null;
        lookSoon();
      }
    };
  }

  function shut() {
    // The drawer leaves from where the finger let it go.
    close();
    clearTimeout(keptOpen);
    keptOpen = window.setTimeout(() => {
      if (drawer.isConnected && isOpen()) {
        settle("half");
      }
    }, KEPT_OPEN);
  }

  function startDrag(y: number): Drag {
    const now = drawer.getBoundingClientRect().height;
    letGo();
    const { full, half } = measure();
    return {
      full,
      half,
      path: [{ at: performance.now(), y }],
      seen: now,
      start: now,
      y,
    };
  }

  function drag(at: Drag, y: number) {
    at.path.push({ at: performance.now(), y });
    at.seen = Math.min(at.full, at.start + at.y - y);
    const height = `${Math.max(at.half, at.seen)}px`;
    drawer.style.height = height;
    drawer.style.maxHeight = height;
    drawer.style.translate = `0 ${Math.max(0, at.half - at.seen)}px`;
  }

  function endDrag(at: Drag) {
    const last = at.path.at(-1);
    const now = performance.now();
    const before = at.path.find((point) => now - point.at < LOOK_BACK);
    const velocity =
      last && before && last.at > before.at
        ? (before.y - last.y) / (last.at - before.at)
        : 0;
    const end = pullEnd({ ...at, velocity });
    if (end === "closed") {
      shut();
    } else {
      settle(end);
    }
  }

  /** Whether the drawer takes this move, and not a list or a control in it. */
  function takes(target: Element, across: number, up: number): boolean {
    if (Math.abs(across) > Math.abs(up)) {
      return false;
    }
    const inside = chain(target, drawer);
    const busy =
      inside.some(
        (element) =>
          element !== drawer && getComputedStyle(element).touchAction === "none"
      ) || inside.some((element) => element.scrollTop > 0);
    if (busy && !target.closest(PULLS)) {
      return false;
    }
    if (up < 0) {
      return true;
    }
    const { full, half } = measure();
    return size() === "half" && full > half;
  }

  function onTouchStart(event: TouchEvent) {
    if (press?.drag) {
      // A second finger: leave the drawer at the nearer height.
      endDrag(press.drag);
    }
    press = null;
    const [touch] = event.touches;
    const target = event.target as Element;
    if (
      event.touches.length !== 1 ||
      !isOpen() ||
      !enabled() ||
      target.closest(OWN_TOUCH) ||
      (target === document.activeElement && target.matches(TYPED))
    ) {
      return;
    }
    press = { drag: null, target, x: touch.clientX, y: touch.clientY };
  }

  function onTouchMove(event: TouchEvent) {
    if (!press) {
      return;
    }
    const [touch] = event.touches;
    if (!press.drag) {
      const across = touch.clientX - press.x;
      const up = press.y - touch.clientY;
      if (Math.hypot(across, up) < SLOP) {
        return;
      }
      if (!(event.cancelable && takes(press.target, across, up))) {
        press = null;
        return;
      }
      press.drag = startDrag(touch.clientY);
    }
    event.preventDefault();
    drag(press.drag, touch.clientY);
  }

  function onTouchEnd() {
    const done = press?.drag;
    press = null;
    if (done) {
      endDrag(done);
    }
  }

  drawer.addEventListener("touchstart", onTouchStart, {
    passive: true,
    signal,
  });
  drawer.addEventListener("touchmove", onTouchMove, {
    passive: false,
    signal,
  });
  drawer.addEventListener("touchend", onTouchEnd, { signal });
  drawer.addEventListener("touchcancel", onTouchEnd, { signal });

  // A narrow window on a computer: the mouse pulls the handle.
  handle?.addEventListener(
    "pointerdown",
    (event) => {
      pulled = false;
      if (event.pointerType !== "mouse" || event.button !== 0 || !enabled()) {
        return;
      }
      const from = event.clientY;
      let mouse: Drag | null = null;
      const over = new AbortController();
      handle.setPointerCapture(event.pointerId);
      handle.addEventListener(
        "pointermove",
        ({ clientY }) => {
          if (!mouse && Math.abs(clientY - from) > SLOP) {
            mouse = startDrag(from);
            pulled = true;
          }
          if (mouse) {
            drag(mouse, clientY);
          }
        },
        { signal: over.signal }
      );
      const end = () => {
        over.abort();
        if (mouse) {
          endDrag(mouse);
        }
      };
      handle.addEventListener("pointerup", end, { signal: over.signal });
      handle.addEventListener("pointercancel", end, { signal: over.signal });
    },
    { signal }
  );
  handle?.addEventListener(
    "click",
    () => {
      if (!pulled && handle.hasAttribute("data-grows")) {
        settle(size() === "full" ? "half" : "full");
      }
      pulled = false;
    },
    { signal }
  );

  /** Typing needs all the room there is above the keyboard. */
  function makeRoom(target: EventTarget | null) {
    if (
      enabled() &&
      target instanceof HTMLElement &&
      drawer.contains(target) &&
      target.matches(TYPED)
    ) {
      if (size() !== "full") {
        settle("full");
      }
      showField(target, drawer);
    }
  }
  drawer.addEventListener("focusin", (event) => makeRoom(event.target), {
    signal,
  });

  const view = window.visualViewport;
  function fitView() {
    const { above, below } =
      view && enabled()
        ? keyboardRoom({
            height: view.height,
            innerHeight: window.innerHeight,
            offsetTop: view.offsetTop,
            scale: view.scale,
          })
        : { above: 0, below: 0 };
    drawer.style.setProperty("--drawer-keyboard", `${below}px`);
    drawer.style.setProperty("--drawer-above", `${above}px`);
    if (below > 0) {
      makeRoom(document.activeElement);
    }
  }
  view?.addEventListener("resize", fitView, { signal });
  view?.addEventListener("scroll", fitView, { signal });

  // A command list that scrolls to its first row scrolls everything around
  // it too. The drawer itself has to stay at its top.
  drawer.addEventListener(
    "scroll",
    () => {
      if (!SCROLLS.test(getComputedStyle(drawer).overflowY)) {
        drawer.scrollTop = 0;
      }
    },
    { passive: true, signal }
  );

  const content = new MutationObserver(lookSoon);
  content.observe(drawer, { childList: true, subtree: true });
  const box = new ResizeObserver(lookSoon);
  box.observe(drawer);
  // A panel that stays on the page opens at half height every time.
  const state = new MutationObserver(() => {
    if (isOpen()) {
      letGo();
      drawer.dataset.drawerSize = "half";
      makeRoom(document.activeElement);
      lookSoon();
    }
  });
  state.observe(drawer, { attributeFilter: ["data-state"] });

  drawer.dataset.drawerSize = "half";
  nameHandle(false);
  fitView();
  makeRoom(document.activeElement);
  lookSoon();

  return () => {
    stop.abort();
    content.disconnect();
    box.disconnect();
    state.disconnect();
    clearTimeout(measuring);
    clearTimeout(keptOpen);
    letGo();
  };
}
