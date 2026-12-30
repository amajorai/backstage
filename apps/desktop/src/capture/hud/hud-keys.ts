// Keys while the capture toolbar has focus. The system-wide shortcuts are
// Rust's; these only act inside the toolbar window.

import { isHeldKey } from "@/capture/held-key";
import { chooseMode, send } from "@/capture/hud/hud-actions";
import type { HudView } from "@/capture/hud/hud-model";
import { modeForKey } from "@/capture/hud/idle-bar";
import type { HudPresentationState } from "@/capture/hud/use-hud";
import type { CaptureHudState } from "@/capture/protocol";

/** Elements where Enter and digits already mean something. */
const KEY_OWNERS = new Set(["BUTTON", "SELECT", "INPUT", "TEXTAREA", "A"]);

const ownsKeys = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && KEY_OWNERS.has(target.tagName);

export interface HudKeyContext {
  state: CaptureHudState;
  view: HudView;
  hud: HudPresentationState;
  /** A toolbar action is running: Enter does not start another recording. */
  busy: boolean;
  /** The display picker is open above the toolbar. */
  pickingDisplay: boolean;
  closeDisplayPicker: () => void;
  onRecord: () => void;
}

/**
 * Escape backs out of the countdown or the question to delete the take, else
 * of the display picker, the preview or the toolbar.
 */
const onEscape = (context: HudKeyContext): void => {
  const { state, view, hud } = context;
  if (view === "countdown") {
    send({ type: "cancelCountdown" });
  } else if (view === "live" && state.askDiscard) {
    send({ type: "keepTake" });
  } else if (context.pickingDisplay) {
    context.closeDisplayPicker();
  } else if (hud.preview) {
    hud.dismissPreview();
  } else if (view === "idle") {
    hud.hide();
  }
};

/** On the idle toolbar, Enter records and a mode key picks the mode. */
const onIdleKey = (event: KeyboardEvent, context: HudKeyContext): void => {
  if (ownsKeys(event.target)) {
    return;
  }
  if (event.key === "Enter" && !context.busy) {
    event.preventDefault();
    context.onRecord();
    return;
  }
  const mode = modeForKey(event.key);
  if (mode) {
    event.preventDefault();
    chooseMode(context.state, mode);
  }
};

/** Handles one keydown of the toolbar window. */
export const handleHudKey = (
  event: KeyboardEvent,
  context: HudKeyContext
): void => {
  if (isHeldKey(event)) {
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    onEscape(context);
    return;
  }
  const plain = !(event.ctrlKey || event.metaKey || event.altKey);
  if (
    context.view !== "idle" ||
    context.hud.presentation === "preview" ||
    !plain
  ) {
    return;
  }
  onIdleKey(event, context);
};
