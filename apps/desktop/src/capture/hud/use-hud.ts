// The HUD window's own state: the recorder snapshot from the main window,
// whether the window is on screen and what it shows, the screenshot preview,
// and keeping the native window exactly as big as its content.

import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { nextHudSize } from "@/capture/hud/hud-size";
import {
  type CaptureHudState,
  type HudPresentation,
  onHudState,
  sendHudCommand,
  subscribe,
} from "@/capture/protocol";
import {
  type HudAnchor,
  hudHide,
  hudShow,
  onHudVisibility,
  onScreenshotTaken,
  type ScreenshotResult,
} from "@/studio/lib/capture-native";

/** The recorder snapshot; asks the main window for it on load. */
export const useHudState = (): CaptureHudState | null => {
  const [state, setState] = useState<CaptureHudState | null>(null);
  useEffect(() => {
    const stop = subscribe(onHudState(setState));
    sendHudCommand({ type: "hello" }).catch(() => undefined);
    return stop;
  }, []);
  return state;
};

/** The current time, refreshed every `intervalMs` while `active`. */
export const useNow = (active: boolean, intervalMs: number): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) {
      return;
    }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [active, intervalMs]);
  return now;
};

export interface HudPresentationState {
  visible: boolean;
  /** What to show; null while hidden (the toolbar is kept rendered, measured). */
  presentation: HudPresentation | null;
  preview: ScreenshotResult | null;
  /** True between asking Rust to show the preview and the window showing. */
  previewShowPending: boolean;
  /** Shown or about to be, known before the next render. */
  isWanted: () => boolean;
  dismissPreview: () => void;
  hide: () => void;
}

/**
 * Follows `capture-hud-visibility` and the screenshots. Shown by a toggle
 * or a menu, the HUD is the toolbar; shown by itself for a screenshot while
 * hidden, only the preview card. A toolbar request from the main window
 * turns a preview into the toolbar.
 */
export const useHudPresentation = (
  state: CaptureHudState | null
): HudPresentationState => {
  const [visible, setVisible] = useState(false);
  const [presentation, setPresentation] = useState<HudPresentation | null>(
    null
  );
  const [preview, setPreview] = useState<ScreenshotResult | null>(null);
  const [previewShowPending, setPreviewShowPending] = useState(false);
  const visibleRef = useRef(false);
  const pendingRef = useRef(false);
  const presentationRef = useRef<HudPresentation | null>(null);
  presentationRef.current = presentation;
  const showPreviewRef = useRef(true);
  showPreviewRef.current = state?.showPreview ?? true;

  useEffect(
    () =>
      subscribe(
        onHudVisibility(({ visible: next }) => {
          if (next && !visibleRef.current) {
            setPresentation(pendingRef.current ? "preview" : "toolbar");
          }
          if (!next) {
            setPresentation(null);
            setPreview(null);
          }
          pendingRef.current = false;
          setPreviewShowPending(false);
          visibleRef.current = next;
          setVisible(next);
        })
      ),
    []
  );

  useEffect(
    () =>
      subscribe(
        onScreenshotTaken((result) => {
          if (!showPreviewRef.current) {
            return;
          }
          setPreview(result);
          if (!visibleRef.current) {
            pendingRef.current = true;
            setPreviewShowPending(true);
            setPresentation("preview");
          }
        })
      ),
    []
  );

  // A menu or the palette asked for the toolbar.
  const lastRequest = useRef<number | null>(null);
  const toolbarRequest = state?.toolbarRequest ?? null;
  useEffect(() => {
    if (toolbarRequest === null) {
      return;
    }
    if (lastRequest.current !== null && toolbarRequest > lastRequest.current) {
      pendingRef.current = false;
      setPreviewShowPending(false);
      if (visibleRef.current) {
        setPresentation("toolbar");
      }
    }
    lastRequest.current = toolbarRequest;
  }, [toolbarRequest]);

  // The main window opens the recorder setup only for the toolbar.
  const reported = visible ? presentation : null;
  useEffect(() => {
    sendHudCommand({ type: "hudPresentation", presentation: reported }).catch(
      () => undefined
    );
  }, [reported]);

  const hide = useCallback(() => {
    hudHide().catch(() => undefined);
  }, []);

  const dismissPreview = useCallback(() => {
    setPreview(null);
    if (presentationRef.current === "preview") {
      hudHide().catch(() => undefined);
    }
  }, []);

  const isWanted = useCallback(
    () => visibleRef.current || pendingRef.current,
    []
  );

  return {
    visible,
    presentation,
    preview,
    previewShowPending,
    isWanted,
    dismissPreview,
    hide,
  };
};

/**
 * Keeps the native HUD window the size of `content` (logical px) while it is
 * on screen, and shows it for a pending preview once the card is measured.
 * A hide takes the preview out of the content, and the observer of the render
 * before can report that smaller size: it asks `isWanted`, not its own render,
 * or the window would come back at once.
 */
export const useHudWindowSize = (
  content: RefObject<HTMLElement | null>,
  { visible, presentation, previewShowPending, isWanted }: HudPresentationState
): void => {
  const lastSent = useRef("");
  const shown = visible || previewShowPending;
  useEffect(() => {
    const element = content.current;
    if (!element) {
      return;
    }
    const anchor: HudAnchor =
      presentation === "preview" ? "bottom-right" : "bottom-center";
    const report = (): void => {
      const box = element.getBoundingClientRect();
      const width = Math.ceil(box.width);
      const height = Math.ceil(box.height);
      const wanted = shown && isWanted();
      const key = nextHudSize(
        { wanted, anchor, width, height },
        lastSent.current
      );
      const changed = key !== lastSent.current;
      lastSent.current = key;
      if (!(wanted && changed)) {
        return;
      }
      hudShow({ anchor, width, height, focus: false }).catch(() => undefined);
    };
    const observer = new ResizeObserver(report);
    observer.observe(element);
    report();
    return () => observer.disconnect();
  }, [content, shown, presentation, isWanted]);
};
