import { TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { noteToolbarView } from "@/capture/capture-errors";
import { DisplayPicker } from "@/capture/hud/display-picker";
import { record, screenshot, send } from "@/capture/hud/hud-actions";
import { HudBar } from "@/capture/hud/hud-bar";
import { handleHudKey } from "@/capture/hud/hud-keys";
import { hudViewOf } from "@/capture/hud/hud-model";
import { HUD_ENTER } from "@/capture/hud/hud-ui";
import { PreviewCard } from "@/capture/hud/PreviewCard";
import {
  useHudPresentation,
  useHudState,
  useHudWindowSize,
  useNow,
} from "@/capture/hud/use-hud";
import { messageOf } from "@/lib/error-message";
import { cn } from "@/lib/utils";
import { STUDIO_ACCENT } from "@/studio/components/studio-theme";

/** How long a failed toolbar action stays on screen. */
const ERROR_MS = 6000;

const Notice = ({ text, tone }: { text: string; tone: "error" | "info" }) => (
  <p
    className={cn(
      "flex max-w-[34rem] items-start gap-2 rounded-2xl bg-popover px-3.5 py-2 text-[12px] text-popover-foreground leading-snug shadow-[0_10px_24px_-10px_rgb(0_0_0/0.7)] ring-1 ring-foreground/10",
      HUD_ENTER
    )}
    role={tone === "error" ? "alert" : "status"}
  >
    <TriangleAlert
      aria-hidden="true"
      className={cn(
        "mt-px size-4 shrink-0",
        tone === "error" ? "text-red-400" : "text-amber-300"
      )}
    />
    {text}
  </p>
);

/**
 * The capture toolbar window: idle choices, the countdown, the recording
 * controls and the screenshot preview. The window is exactly as big as this
 * content; everything around it is transparent.
 */
export const HudApp = () => {
  const state = useHudState();
  const hud = useHudPresentation(state);
  const contentRef = useRef<HTMLDivElement>(null);
  useHudWindowSize(contentRef, hud);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickingDisplay, setPickingDisplay] = useState(false);

  const view = state ? hudViewOf(state.phase) : "idle";
  useEffect(() => noteToolbarView(view), [view]);
  const now = useNow(
    hud.visible && (view === "live" || view === "finishing"),
    250
  );

  // The display picker belongs to the visible toolbar's Display and Area
  // modes and closes with them.
  const canPickDisplay =
    hud.presentation === "toolbar" &&
    view === "idle" &&
    state !== null &&
    state.mode !== "window" &&
    state.displays.length > 1;
  useEffect(() => {
    if (!canPickDisplay) {
      setPickingDisplay(false);
    }
  }, [canPickDisplay]);

  useEffect(() => {
    if (!error) {
      return;
    }
    const timer = setTimeout(() => setError(null), ERROR_MS);
    return () => clearTimeout(timer);
  }, [error]);

  const attempt = (action: () => Promise<void>, failure: string): void => {
    setError(null);
    setBusy(true);
    action()
      .catch((reason: unknown) => setError(`${failure} ${messageOf(reason)}`))
      .finally(() => setBusy(false));
  };

  const onRecord = (): void => {
    if (state) {
      attempt(() => record(state), "The recording could not start.");
    }
  };
  const onScreenshot = (): void => {
    if (state) {
      attempt(
        () => screenshot(state.mode),
        "The screenshot could not be taken."
      );
    }
  };

  // Keys while the toolbar has focus. The system-wide shortcuts are Rust's.
  const keysRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keysRef.current = (event: KeyboardEvent) => {
    if (state) {
      handleHudKey(event, {
        state,
        view,
        hud,
        busy,
        pickingDisplay,
        closeDisplayPicker: () => setPickingDisplay(false),
        onRecord,
      });
    }
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => keysRef.current(event);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const previewOnly = hud.presentation === "preview";
  const notice = view === "countdown" || previewOnly ? null : state?.notice;

  return (
    <div
      className={cn(
        "fixed bottom-0 flex w-max flex-col gap-2 p-3 pb-5 font-sans",
        previewOnly
          ? "right-0 items-end"
          : "left-1/2 -translate-x-1/2 items-center",
        STUDIO_ACCENT
      )}
      ref={contentRef}
    >
      {hud.preview ? (
        <PreviewCard
          key={hud.preview.id}
          onDismiss={hud.dismissPreview}
          result={hud.preview}
        />
      ) : null}
      {error ? <Notice text={error} tone="error" /> : null}
      {notice && !error ? <Notice text={notice} tone="info" /> : null}
      {state && canPickDisplay && pickingDisplay ? (
        <DisplayPicker
          choice={state.displayChoice}
          onChoose={(displayId) => {
            send({ type: "setDisplay", displayId });
            setPickingDisplay(false);
          }}
        />
      ) : null}
      {state && !previewOnly ? (
        <div className={HUD_ENTER} key={view}>
          <HudBar
            busy={busy}
            now={now}
            onHide={hud.hide}
            onPickDisplay={() => setPickingDisplay((open) => !open)}
            onRecord={onRecord}
            onScreenshot={onScreenshot}
            pickingDisplay={pickingDisplay}
            state={state}
            view={view}
          />
        </div>
      ) : null}
    </div>
  );
};
