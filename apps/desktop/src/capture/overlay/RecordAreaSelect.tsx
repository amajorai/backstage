import { useMemo, useState } from "react";
import { useHudState } from "@/capture/hud/use-hud";
import { GRAB_CURSOR } from "@/capture/overlay/area-edit";
import {
  AREA_BAR,
  AreaGrips,
  AreaToolbar,
  TakeOutline,
} from "@/capture/overlay/area-select-parts";
import {
  toCssRect,
  toolbarPosition,
  toPhysicalRect,
  viewportOf,
  windowAt,
  windowsOnDisplay,
} from "@/capture/overlay/geometry";
import {
  DimmedCutout,
  HintStrip,
  SizeTag,
  scaleOf,
  useReadyOnce,
} from "@/capture/overlay/overlay-ui";
import { useAreaKeys, useAreaPointer } from "@/capture/overlay/use-area-input";
import { sendHudCommand } from "@/capture/protocol";
import {
  type OverlaySession,
  type Rect,
  screenshotCancel,
} from "@/studio/lib/capture-native";
import { clampRegion, MIN_REGION_SIDE } from "@/studio/recorder/recording-math";

const DRAW_HINTS = [
  "Drag to mark the area",
  "Click a window to use its size",
  "Esc to cancel",
] as const;

/**
 * The area to record, over the live screen: drag it, then move it, pull
 * its eight handles or nudge it with the arrows (Shift for 10 px, Alt to
 * resize). Enter or Record starts the take; the overlay then turns
 * click-through and shows only a dashed outline around the area.
 */
export const RecordAreaSelect = ({ session }: { session: OverlaySession }) => {
  const scale = scaleOf(session);
  const viewport = viewportOf(session.display, scale);
  const minSide = MIN_REGION_SIDE / scale;
  const windows = useMemo(
    () => windowsOnDisplay(session.windows, session.display, scale),
    [session, scale]
  );
  const hudState = useHudState();
  const [rect, setRect] = useState<Rect | null>(
    session.mode === "display" ? viewport : null
  );
  const { cursor, drag, onPointerDown, onPointerMove, onPointerUp } =
    useAreaPointer({ rect, setRect, viewport, minSide, windows });
  const [outline, setOutline] = useState<Rect | null>(null);
  const [cancelled, setCancelled] = useState(false);
  useReadyOnce(session.sessionId, true);

  const physical = rect
    ? clampRegion(toPhysicalRect(rect, scale, session.display), session.display)
    : null;

  const startRecording = (): void => {
    if (!physical || outline) {
      return;
    }
    setOutline(toCssRect(physical, scale));
    sendHudCommand({
      type: "startWithTarget",
      target: { kind: "region", displayId: session.display.id, rect: physical },
    }).catch(() => undefined);
  };
  const cancel = (): void => {
    if (!(cancelled || outline)) {
      setCancelled(true);
      screenshotCancel(session.sessionId).catch(() => undefined);
    }
  };

  useAreaKeys({
    active: !(outline || cancelled),
    rect,
    setRect,
    viewport,
    minSide,
    onCancel: cancel,
    onRecord: startRecording,
  });

  if (cancelled) {
    return null;
  }

  if (outline) {
    return <TakeOutline outline={outline} phase={hudState?.phase} />;
  }

  const hovered = !rect && cursor && !drag ? windowAt(windows, cursor) : null;
  const shown = rect ?? hovered?.rect ?? null;
  const editing = rect !== null && drag === null;
  const bar = rect ? toolbarPosition(rect, AREA_BAR, viewport) : null;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the full-screen area surface takes pointer drags, not a control; Esc, Enter and the arrows are its keyboard.
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: as above.
    <div
      className="fixed inset-0 cursor-crosshair overflow-hidden"
      onContextMenu={(event) => {
        event.preventDefault();
        cancel();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      style={{
        width: viewport.width,
        height: viewport.height,
        cursor:
          drag && drag.grab !== "draw" ? GRAB_CURSOR[drag.grab] : undefined,
      }}
    >
      <DimmedCutout dashed={!rect} rect={shown} />
      {rect ? <AreaGrips editing={editing} rect={rect} /> : null}
      {shown ? (
        <SizeTag
          physical={physical ?? toPhysicalRect(shown, scale, session.display)}
          rect={shown}
          viewport={viewport}
        />
      ) : null}
      {rect ? null : <HintStrip hints={DRAW_HINTS} />}
      {editing && bar ? (
        <AreaToolbar
          onCancel={cancel}
          onRecord={startRecording}
          position={bar}
        />
      ) : null}
    </div>
  );
};
