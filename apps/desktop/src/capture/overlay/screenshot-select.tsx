import { useEffect, useMemo, useRef, useState } from "react";
import { isHeldKey } from "@/capture/held-key";
import {
  isDrag,
  type Point,
  pointOf,
  rectFromPoints,
  toPhysicalRect,
  viewportOf,
  windowAt,
  windowsOnDisplay,
} from "@/capture/overlay/geometry";
import { Loupe } from "@/capture/overlay/Loupe";
import {
  DimmedCutout,
  HintStrip,
  SizeTag,
  scaleOf,
  useReadyOnce,
} from "@/capture/overlay/overlay-ui";
import { shortcutKey } from "@/lib/shortcut-key";
import {
  type OverlaySession,
  type Rect,
  screenshotCancel,
  screenshotCommit,
} from "@/studio/lib/capture-native";

const HINTS = [
  "Drag for an area",
  "Click a window",
  "Space for the whole screen",
  "Esc to cancel",
] as const;

/** The hints move out of the way of a cursor this close to the top (CSS px). */
const HINT_CLEARANCE = 90;

const logFailure = (action: string) => (error: unknown) => {
  console.error(`[Capture] ${action} failed`, error);
};

/**
 * Screenshot selection on the frozen frame: hover highlights the window
 * under the cursor, a click takes it, a drag takes an area the moment the
 * button is released, Space or F takes the whole display, Enter takes what
 * is highlighted, Esc cancels.
 */
export const ScreenshotSelect = ({ session }: { session: OverlaySession }) => {
  const scale = scaleOf(session);
  const viewport = viewportOf(session.display, scale);
  const windows = useMemo(
    () => windowsOnDisplay(session.windows, session.display, scale),
    [session, scale]
  );
  const frameRef = useRef<HTMLImageElement>(null);
  const [decoded, setDecoded] = useState(session.frameUrl === null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [dragStart, setDragStart] = useState<Point | null>(null);
  const [done, setDone] = useState(false);
  useReadyOnce(session.sessionId, decoded);

  const dragging =
    dragStart !== null && cursor !== null && isDrag(dragStart, cursor);
  const hovered = cursor && !dragging ? windowAt(windows, cursor) : null;
  let selection: Rect | null = null;
  if (dragging && dragStart && cursor) {
    selection = rectFromPoints(dragStart, cursor);
  } else if (hovered) {
    selection = hovered.rect;
  }

  const commit = (rect: Rect): void => {
    const physical = toPhysicalRect(rect, scale, session.display);
    if (done || physical.width < 1 || physical.height < 1) {
      return;
    }
    setDone(true);
    screenshotCommit(session.sessionId, physical).catch(logFailure("commit"));
  };
  const cancel = (): void => {
    if (!done) {
      setDone(true);
      screenshotCancel(session.sessionId).catch(logFailure("cancel"));
    }
  };

  const keysRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keysRef.current = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
      return;
    }
    // Also the keys of the shortcut that opened the picker, still held.
    if (isHeldKey(event) || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    if (event.key === " " || shortcutKey(event) === "f") {
      event.preventDefault();
      commit(viewport);
    } else if (event.key === "Enter") {
      event.preventDefault();
      commit(selection ?? viewport);
    }
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => keysRef.current(event);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the full-screen selection surface takes pointer drags and clicks, not a control; Esc, Space, F and Enter are its keyboard.
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: as above.
    <div
      className="fixed inset-0 cursor-crosshair overflow-hidden"
      onContextMenu={(event) => {
        event.preventDefault();
        if (dragStart) {
          setDragStart(null);
        } else {
          cancel();
        }
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragStart(pointOf(event));
        setCursor(pointOf(event));
      }}
      onPointerMove={(event) => setCursor(pointOf(event))}
      onPointerUp={(event) => {
        if (event.button !== 0 || !dragStart) {
          return;
        }
        const end = pointOf(event);
        setDragStart(null);
        if (isDrag(dragStart, end)) {
          commit(rectFromPoints(dragStart, end));
        } else {
          commit(windowAt(windows, end)?.rect ?? viewport);
        }
      }}
      style={{ width: viewport.width, height: viewport.height }}
    >
      {session.frameUrl ? (
        // biome-ignore lint/performance/noImgElement: a local frozen frame, in a Vite app with no image optimiser.
        // biome-ignore lint/a11y/noNoninteractiveElementInteractions: onLoad and onError are load events, not user interactions.
        <img
          alt=""
          className="pointer-events-none absolute inset-0 select-none"
          decoding="sync"
          draggable={false}
          height={viewport.height}
          onError={() => setDecoded(true)}
          onLoad={(event) => {
            event.currentTarget
              .decode()
              .catch(() => undefined)
              .finally(() => setDecoded(true));
          }}
          ref={frameRef}
          src={session.frameUrl}
          style={{ width: viewport.width, height: viewport.height }}
          width={viewport.width}
        />
      ) : null}
      {done ? null : (
        <>
          <DimmedCutout rect={selection} />
          {selection ? (
            <SizeTag
              physical={toPhysicalRect(selection, scale, session.display)}
              rect={selection}
              viewport={viewport}
            />
          ) : null}
          {!cursor || cursor.y > HINT_CLEARANCE ? (
            <HintStrip hints={HINTS} />
          ) : null}
          {cursor && frameRef.current ? (
            <Loupe
              cursor={cursor}
              frame={frameRef.current}
              scale={scale}
              viewport={viewport}
            />
          ) : null}
        </>
      )}
    </div>
  );
};
