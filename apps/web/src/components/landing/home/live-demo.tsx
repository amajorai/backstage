"use client";

// The hero's window, and the real app behind it. The drawn editor plays until
// a visitor asks to try it; then the desktop app itself, built for the browser
// (apps/desktop/demo, served at /demo), opens in its place with example
// projects. Nothing a visitor does there leaves their browser. While it runs,
// the bar says the real app is a free download: every feature works, and a
// license only takes the badge off exports (src/lib/watermark-entitlement.ts).

import { ArrowDownToLine, ExternalLink, Play, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { click as playClick } from "@/lib/sounds";
import { EditorWindow } from "./editor";
import "./live-demo.css";

type State = "idle" | "loading" | "live" | "failed";

/** The demo has this long to draw its first screen before we offer a way out. */
const START_TIMEOUT_MS = 30_000;

const demoUrl = (theme: "dark" | "light") => `/demo/index.html?theme=${theme}`;

/**
 * The app's own first window is 1200 wide (src-tauri/tauri.conf.json). In a
 * narrower hero it keeps that layout and is drawn smaller, as a screenshot
 * of the real window would be, instead of squeezing its panels.
 */
const APP_WIDTH = 1200;

/** Fits the app's window into the hero: its width in app pixels and scale. */
const useAppFit = (element: HTMLElement | null, active: boolean) => {
  const [fit, setFit] = useState({ width: APP_WIDTH, scale: 1 });
  useEffect(() => {
    if (!(element && active)) {
      return;
    }
    const measure = () => {
      const shown = element.clientWidth;
      const width = Math.max(shown, APP_WIDTH);
      setFit({ width, scale: shown / width });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, active]);
  return fit;
};

/** The theme the page shows: the light switch, or the system's. */
const pageTheme = (node: HTMLElement | null): "dark" | "light" => {
  const chosen = node?.closest<HTMLElement>(".bh")?.dataset.theme;
  if (chosen === "light" || chosen === "dark") {
    return chosen;
  }
  return window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
};

export function LiveDemo({ onDownload }: { onDownload: () => void }) {
  const [state, setState] = useState<State>("idle");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const root = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [windowBox, setWindowBox] = useState<HTMLDivElement | null>(null);
  const fit = useAppFit(windowBox, state !== "idle");

  const open = () => {
    playClick();
    setTheme(pageTheme(root.current));
    setState("loading");
  };

  const close = useCallback(() => {
    setState("idle");
  }, []);

  useEffect(() => {
    if (state === "idle") {
      return;
    }
    const onMessage = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== frame.current?.contentWindow
      ) {
        return;
      }
      const data = event.data as { source?: string; type?: string } | null;
      if (data?.source !== "backstage-demo") {
        return;
      }
      if (data.type === "ready") {
        setState("live");
      } else if (data.type === "failed") {
        setState("failed");
      } else if (data.type === "close") {
        close();
      } else if (data.type === "download") {
        onDownload();
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [state, close, onDownload]);

  useEffect(() => {
    if (state !== "loading") {
      return;
    }
    const timer = window.setTimeout(() => setState("failed"), START_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Move focus into the app once it is on screen, so keys work at once.
  useEffect(() => {
    if (state === "live") {
      frame.current?.focus();
    }
  }, [state]);

  const running = state !== "idle";

  return (
    <div className="bh-live" data-state={state} ref={root}>
      <div className="bh-live-bar">
        <div className="bh-glass bh-live-island">
          {running ? (
            <>
              <p className="bh-live-note">
                {state === "failed" ? (
                  "The demo did not open here. The app is a free download."
                ) : (
                  <>
                    <span className="bh-live-note-lead">
                      Like it? Download Backstage free for your own projects.
                    </span>{" "}
                    <span className="bh-live-note-more">
                      A license only removes the watermark on export.
                    </span>
                  </>
                )}
              </p>
              <a
                className="bh-live-chip"
                data-look="ink"
                href="/download"
                onClick={playClick}
              >
                <ArrowDownToLine
                  aria-hidden="true"
                  size={15}
                  strokeWidth={2.2}
                />
                Download free
              </a>
              <a
                aria-label="Open the demo in a new tab"
                className="bh-live-chip"
                data-fold
                href={demoUrl(theme)}
                rel="noopener"
                target="_blank"
                title="Open the demo in a new tab"
              >
                <ExternalLink aria-hidden="true" size={15} strokeWidth={2.2} />
                <span>Open in a new tab</span>
              </a>
              <button
                aria-label="Close the demo"
                className="bh-live-chip"
                data-fold
                onClick={close}
                title="Close the demo"
                type="button"
              >
                <X aria-hidden="true" size={15} strokeWidth={2.4} />
                <span>Close the demo</span>
              </button>
            </>
          ) : (
            <>
              <button className="bh-live-try" onClick={open} type="button">
                <Play aria-hidden="true" fill="currentColor" size={14} />
                Try the live demo
              </button>
              <p className="bh-live-note bh-live-note-idle">
                The real app, running in your browser
              </p>
            </>
          )}
        </div>
      </div>

      <div className="bh-live-window" ref={setWindowBox}>
        {state !== "live" && (
          <div className="bh-live-poster">
            <EditorWindow />
            {state === "idle" ? (
              // A bigger target for the pointer; keyboards and screen readers
              // use the button above.
              <button
                aria-hidden="true"
                className="bh-live-cover"
                onClick={open}
                tabIndex={-1}
                type="button"
              >
                <span className="bh-live-cover-chip">
                  <Play aria-hidden="true" fill="currentColor" size={16} />
                  Try it right here
                </span>
              </button>
            ) : (
              <output aria-live="polite" className="bh-live-cover">
                <span className="bh-live-cover-chip">
                  {state === "failed" ? (
                    "It did not open. Try it in a new tab."
                  ) : (
                    <>
                      <span aria-hidden="true" className="bh-live-spinner" />
                      Opening Backstage
                    </>
                  )}
                </span>
              </output>
            )}
          </div>
        )}
        {running && (
          <iframe
            allow="fullscreen; clipboard-write"
            className="bh-live-frame"
            ref={frame}
            src={demoUrl(theme)}
            style={{
              width: fit.width,
              height: fit.width * 0.625,
              transform: fit.scale < 1 ? `scale(${fit.scale})` : undefined,
            }}
            title="Backstage live demo"
          />
        )}
      </div>
    </div>
  );
}
