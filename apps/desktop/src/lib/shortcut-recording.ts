// While a field waits for the keys of a new shortcut, no other shortcut of
// the app may run. The listeners below go on the window before all others
// (`main.tsx`), so they can keep a key press from everyone else: stopping it
// from a listener that came later is too late for the ones before it.

export interface KeyRecorder {
  onKeyDown: (event: KeyboardEvent) => void;
  onKeyUp: (event: KeyboardEvent) => void;
}

let recorder: KeyRecorder | null = null;

const takeKey = (event: Event): void => {
  if (!recorder) {
    return;
  }
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event.type === "keydown") {
    recorder.onKeyDown(event as KeyboardEvent);
  } else {
    recorder.onKeyUp(event as KeyboardEvent);
  }
};

/** Call once, before anything else listens for keys. */
export const watchKeysFirst = (target: EventTarget = window): void => {
  target.addEventListener("keydown", takeKey, true);
  target.addEventListener("keyup", takeKey, true);
};

/** Gives every key press to `next` alone. Returns the function that ends it. */
export const recordKeys = (
  next: KeyRecorder,
  target: EventTarget = window
): (() => void) => {
  // Does nothing when the listeners are there already.
  watchKeysFirst(target);
  recorder = next;
  return () => {
    if (recorder === next) {
      recorder = null;
    }
  };
};

/**
 * Calls `stop` when the user presses the pointer outside the field or leaves
 * the window. A clicked button never gets the focus on a Mac, so waiting for
 * it to lose the focus is not enough. Returns the function that ends it.
 */
export const watchForLeaving = (
  isInField: (pressed: EventTarget | null) => boolean,
  stop: () => void,
  target: EventTarget = window
): (() => void) => {
  const onPointerDown = (event: Event): void => {
    if (!isInField(event.target)) {
      stop();
    }
  };
  target.addEventListener("pointerdown", onPointerDown, true);
  target.addEventListener("blur", stop);
  return () => {
    target.removeEventListener("pointerdown", onPointerDown, true);
    target.removeEventListener("blur", stop);
  };
};
