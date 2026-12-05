import {
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AiMarksOverlay } from "@/studio/components/AiMarksOverlay";
import { ClipTrack } from "@/studio/components/ClipTrack";
import { Playhead } from "@/studio/components/Playhead";
import { RemotePlayheads } from "@/studio/components/RemotePlayheads";
import { TimeRuler } from "@/studio/components/TimeRuler";
import { Transport } from "@/studio/components/Transport";
import {
  AUDIO_TRACK_HEIGHT_PX,
  CLIP_TRACK_HEIGHT_PX,
  msToPx,
  pxToMs,
  RULER_HEIGHT_PX,
  TIMELINE_START_PX,
  timeAtClientX,
  ZOOM_TRACK_HEIGHT_PX,
} from "@/studio/components/timeline-geometry";
import { WaveformTrack } from "@/studio/components/WaveformTrack";
import { ZoomTrack } from "@/studio/components/ZoomTrack";
import { formatTime } from "@/studio/lib/format";
import { outputDuration } from "@/studio/lib/timeline";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";

/**
 * Empty space after the end of the video (CSS px). With the margin of
 * "fit timeline" it adds up to the viewport, so a fitted timeline has nothing
 * to scroll and shows no scrollbar.
 */
const TRAILING_SPACE_PX = 20;
/** How strongly one wheel notch zooms the timeline. */
const WHEEL_ZOOM_SENSITIVITY = 0.0015;
/** Margin kept left of the playhead when the view follows playback (CSS px). */
const FOLLOW_MARGIN_PX = 48;
/**
 * The rows are told the scroll position in steps of this size (CSS px), and
 * draw one step more than the viewport. Scrolling inside a step renders
 * nothing; without it every scroll event rendered the whole timeline.
 */
const SCROLL_STEP_PX = 320;

const scrollWindowStart = (scrollLeft: number): number =>
  Math.floor(Math.max(0, scrollLeft) / SCROLL_STEP_PX) * SCROLL_STEP_PX;

interface ZoomAnchor {
  timeMs: number;
  offsetPx: number;
}

/**
 * Transport bar and the timeline rows: ruler, clips, zooms, waveform.
 * Ctrl/Cmd + wheel zooms around the pointer, the wheel scrolls. Its height is
 * the height of its rows, so the preview gets the rest of the window.
 */
export const Timeline = () => {
  const store = useVideoEditorStore();
  const pxPerSecond = useVideoEditor((state) => state.pxPerSecond);
  const clips = useVideoEditor((state) => state.edit.clips);
  const hasAudio = useVideoEditor((state) => {
    const { microphone, systemAudio, display } = state.project.sources;
    return Boolean(microphone || systemAudio || display.hasAudio);
  });
  const durationMs = outputDuration(clips);
  const scrollRef = useRef<HTMLDivElement>(null);
  const hoverRef = useRef<HTMLDivElement>(null);
  const hoverLabelRef = useRef<HTMLSpanElement>(null);
  const anchorRef = useRef<ZoomAnchor | null>(null);
  const [windowStart, setWindowStart] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(0);

  const contentWidth = Math.max(
    viewportWidth,
    TIMELINE_START_PX + msToPx(durationMs, pxPerSecond) + TRAILING_SPACE_PX
  );
  const tracksHeight =
    RULER_HEIGHT_PX +
    CLIP_TRACK_HEIGHT_PX +
    ZOOM_TRACK_HEIGHT_PX +
    (hasAudio ? AUDIO_TRACK_HEIGHT_PX : 0);
  // Never past the end of the content: a wider row would add scroll range.
  const windowWidth = Math.max(
    0,
    Math.min(viewportWidth + SCROLL_STEP_PX, contentWidth - windowStart)
  );

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(() => {
      setViewportWidth(element.clientWidth);
      store.getState().setTimelineWidth(element.clientWidth);
    });
    observer.observe(element);

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const state = store.getState();
        const offsetPx = event.clientX - element.getBoundingClientRect().left;
        anchorRef.current = {
          timeMs: pxToMs(
            element.scrollLeft + offsetPx - TIMELINE_START_PX,
            state.pxPerSecond
          ),
          offsetPx,
        };
        state.setPxPerSecond(
          state.pxPerSecond * Math.exp(-event.deltaY * WHEEL_ZOOM_SENSITIVITY)
        );
        return;
      }
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        event.preventDefault();
        element.scrollLeft += event.deltaY;
      }
    };
    element.addEventListener("wheel", onWheel, { passive: false });

    const unsubscribe = store.subscribe((state, previous) => {
      if (!state.playing || state.playheadMs === previous.playheadMs) {
        return;
      }
      const x = TIMELINE_START_PX + msToPx(state.playheadMs, state.pxPerSecond);
      const visibleEnd = element.scrollLeft + element.clientWidth;
      if (x < element.scrollLeft || x > visibleEnd - FOLLOW_MARGIN_PX) {
        element.scrollLeft = Math.max(0, x - FOLLOW_MARGIN_PX);
      }
    });

    return () => {
      observer.disconnect();
      element.removeEventListener("wheel", onWheel);
      unsubscribe();
    };
  }, [store]);

  // Keep the time under the pointer in place after a wheel zoom.
  useLayoutEffect(() => {
    const element = scrollRef.current;
    const anchor = anchorRef.current;
    if (!(element && anchor)) {
      return;
    }
    anchorRef.current = null;
    element.scrollLeft = Math.max(
      0,
      TIMELINE_START_PX + msToPx(anchor.timeMs, pxPerSecond) - anchor.offsetPx
    );
    setWindowStart(scrollWindowStart(element.scrollLeft));
  }, [pxPerSecond]);

  const hideHover = () => {
    if (hoverRef.current) {
      hoverRef.current.style.opacity = "0";
    }
  };

  // A faint line and the time under the pointer, so a click lands where you
  // expect. Written to the DOM directly: it moves with every pointer event.
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const line = hoverRef.current;
    const label = hoverLabelRef.current;
    if (!(line && label)) {
      return;
    }
    if (event.pointerType !== "mouse" || event.buttons !== 0) {
      hideHover();
      return;
    }
    const state = store.getState();
    const timeMs = timeAtClientX(
      event.clientX,
      event.currentTarget,
      state.pxPerSecond
    );
    if (timeMs < 0 || timeMs > outputDuration(state.edit.clips)) {
      hideHover();
      return;
    }
    const left = TIMELINE_START_PX + msToPx(timeMs, state.pxPerSecond);
    line.style.transform = `translate3d(${left}px, 0, 0)`;
    line.style.opacity = "1";
    label.textContent = formatTime(timeMs);
  };

  // A click on empty track space moves the playhead there and clears the
  // selection. Clips and zooms handle their own clicks.
  const onBackgroundClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (
      target === event.currentTarget ||
      (target instanceof HTMLElement && target.dataset.track !== undefined)
    ) {
      const state = store.getState();
      state.select(null);
      state.setPlayhead(
        timeAtClientX(event.clientX, event.currentTarget, state.pxPerSecond)
      );
    }
  };

  return (
    <section aria-label="Timeline" className="flex flex-col bg-background">
      <Transport />
      <div className="flex">
        <div
          aria-hidden="true"
          className="flex w-14 shrink-0 select-none flex-col border-border border-r text-[11px] text-muted-foreground"
        >
          <div
            className="border-border border-b"
            style={{ height: RULER_HEIGHT_PX }}
          />
          <div
            className="flex items-center px-2"
            style={{ height: CLIP_TRACK_HEIGHT_PX }}
          >
            Clips
          </div>
          <div
            className="flex items-center px-2"
            style={{ height: ZOOM_TRACK_HEIGHT_PX }}
          >
            Zoom
          </div>
          {hasAudio && (
            <div
              className="flex items-center px-2"
              style={{ height: AUDIO_TRACK_HEIGHT_PX }}
            >
              Audio
            </div>
          )}
        </div>
        <div
          className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden [scrollbar-width:thin]"
          onScroll={(event) =>
            setWindowStart(scrollWindowStart(event.currentTarget.scrollLeft))
          }
          ref={scrollRef}
        >
          {/* biome-ignore lint/a11y/noStaticElementInteractions: clicking empty track space moves the playhead, a pointer convenience; the ruler is the keyboard slider. */}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: see above. */}
          {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: see above. */}
          <div
            className="relative select-none"
            onClick={onBackgroundClick}
            onPointerLeave={hideHover}
            onPointerMove={onPointerMove}
            style={{ width: contentWidth, height: tracksHeight }}
          >
            <TimeRuler
              durationMs={durationMs}
              pxPerSecond={pxPerSecond}
              scrollLeft={windowStart}
              viewportWidth={windowWidth}
            />
            <ClipTrack pxPerSecond={pxPerSecond} />
            <AiMarksOverlay pxPerSecond={pxPerSecond} />
            <ZoomTrack pxPerSecond={pxPerSecond} />
            {hasAudio && (
              <WaveformTrack
                durationMs={durationMs}
                pxPerSecond={pxPerSecond}
                scrollLeft={windowStart}
                viewportWidth={windowWidth}
              />
            )}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 left-0 z-10 w-px bg-foreground/35 opacity-0 transition-opacity duration-100 will-change-transform"
              ref={hoverRef}
            >
              <span
                className="absolute top-0.5 left-1.5 whitespace-nowrap rounded bg-foreground px-1 py-px font-medium text-[11px] text-background tabular-nums leading-4"
                ref={hoverLabelRef}
              />
            </div>
            <RemotePlayheads pxPerSecond={pxPerSecond} />
            <Playhead pxPerSecond={pxPerSecond} />
          </div>
        </div>
      </div>
    </section>
  );
};
