// Pieces every overlay mode draws: the dimmed screen with a bright cut-out,
// the size tag, the hint strip, and the session plumbing.

import { useEffect, useRef, useState } from "react";
import {
  labelPosition,
  type Size,
  sizeLabel,
} from "@/capture/overlay/geometry";
import { subscribe } from "@/capture/protocol";
import { cn } from "@/lib/utils";
import {
  type OverlaySession,
  onOverlaySession,
  overlayReady,
  type Rect,
} from "@/studio/lib/capture-native";

/** How dark the screen is outside the selection. */
const DIM = "rgb(0 0 0 / 0.42)";

/** The latest overlay session from Rust; each one starts the overlay fresh. */
export const useOverlaySession = (): OverlaySession | null => {
  const [session, setSession] = useState<OverlaySession | null>(null);
  useEffect(() => subscribe(onOverlaySession(setSession)), []);
  return session;
};

/** Tells Rust the session is on screen (frame decoded), once. */
export const useReadyOnce = (sessionId: string, ready: boolean): void => {
  const sent = useRef(false);
  useEffect(() => {
    if (!ready || sent.current) {
      return;
    }
    sent.current = true;
    // One frame later, so the first paint with the session is done.
    requestAnimationFrame(() => {
      overlayReady(sessionId).catch(() => undefined);
    });
  }, [sessionId, ready]);
};

/** The device pixel ratio of the session's display. */
export const scaleOf = (session: OverlaySession): number =>
  session.display.scaleFactor > 0
    ? session.display.scaleFactor
    : window.devicePixelRatio || 1;

/**
 * Dims the whole screen, leaving `rect` bright with an accent border. Without
 * a rect the whole screen is dimmed.
 */
export const DimmedCutout = ({
  rect,
  dashed = false,
  className,
}: {
  rect: Rect | null;
  dashed?: boolean;
  className?: string;
}) =>
  rect ? (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute border-2 border-primary",
        dashed && "border-dashed",
        className
      )}
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        boxShadow: `0 0 0 100000px ${DIM}`,
      }}
    />
  ) : (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      style={{ background: DIM }}
    />
  );

const TAG_SIZE = { width: 132, height: 26 };

/** "1280 × 720" in physical pixels, just above the selection. */
export const SizeTag = ({
  rect,
  physical,
  viewport,
}: {
  rect: Rect;
  physical: Size;
  viewport: Size;
}) => {
  const position = labelPosition(rect, TAG_SIZE, viewport);
  return (
    <output
      className="pointer-events-none absolute flex h-[26px] items-center rounded-md bg-black/80 px-2 font-medium text-[12px] text-white tabular-nums shadow-md"
      style={{ left: position.x, top: position.y }}
    >
      {sizeLabel(physical)}
    </output>
  );
};

/** The keys of the current mode, at the top centre of the screen. */
export const HintStrip = ({ hints }: { hints: readonly string[] }) => (
  <div className="pointer-events-none absolute inset-x-0 top-6 flex justify-center">
    <div className="fade-in flex animate-in items-center gap-1 rounded-full bg-black/75 px-2 py-1.5 text-[12px] text-white/90 shadow-lg duration-150">
      {hints.map((hint) => (
        <span className="rounded-full px-2.5 py-0.5" key={hint}>
          {hint}
        </span>
      ))}
    </div>
  </div>
);
