import { useEffect, useMemo, useRef, useState } from "react";
import {
  type Point,
  pointOf,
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
import { sendHudCommand } from "@/capture/protocol";
import {
  type OverlaySession,
  overlayHide,
  screenshotCancel,
} from "@/studio/lib/capture-native";

const HINTS = ["Click the window to record", "Esc to cancel"] as const;

/**
 * Picking a window to record, over the live screen: the window under the
 * cursor lights up, a click records it, Esc cancels.
 */
export const RecordWindowPick = ({ session }: { session: OverlaySession }) => {
  const scale = scaleOf(session);
  const viewport = viewportOf(session.display, scale);
  const windows = useMemo(
    () => windowsOnDisplay(session.windows, session.display, scale),
    [session, scale]
  );
  const [cursor, setCursor] = useState<Point | null>(null);
  const [done, setDone] = useState(false);
  useReadyOnce(session.sessionId, true);
  const hovered = cursor ? windowAt(windows, cursor) : null;

  const cancel = (): void => {
    if (!done) {
      setDone(true);
      screenshotCancel(session.sessionId).catch(() => undefined);
    }
  };

  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the full-screen window picker takes pointer clicks, not a control; Esc is its keyboard.
    <div
      className="fixed inset-0 cursor-pointer overflow-hidden"
      onClick={(event) => {
        const picked = windowAt(windows, pointOf(event));
        if (!picked || done) {
          return;
        }
        setDone(true);
        sendHudCommand({
          type: "startWithTarget",
          target: { kind: "window", windowId: picked.id },
        }).catch(() => undefined);
        overlayHide().catch(() => undefined);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        cancel();
      }}
      onPointerMove={(event) => setCursor(pointOf(event))}
      role="presentation"
      style={{ width: viewport.width, height: viewport.height }}
    >
      {done ? null : (
        <>
          <DimmedCutout rect={hovered?.rect ?? null} />
          {hovered ? (
            <>
              <SizeTag
                physical={toPhysicalRect(hovered.rect, scale, session.display)}
                rect={hovered.rect}
                viewport={viewport}
              />
              <div
                className="pointer-events-none absolute flex items-center justify-center"
                style={{
                  left: hovered.rect.x,
                  top: hovered.rect.y,
                  width: hovered.rect.width,
                  height: hovered.rect.height,
                }}
              >
                <span className="max-w-[80%] truncate rounded-full bg-black/75 px-3.5 py-1.5 font-medium text-[13px] text-white shadow-lg">
                  {hovered.appName || hovered.title}
                </span>
              </div>
            </>
          ) : null}
          <HintStrip hints={HINTS} />
        </>
      )}
    </div>
  );
};
