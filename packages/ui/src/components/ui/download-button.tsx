"use client";

/*
 * Adapted from beUI's Download Button (beui.dev/micro-interactions/
 * download-button): the tray, the arrow that drops into it and the check.
 * Its licence:
 *
 * MIT License
 *
 * Copyright (c) 2026 Saurabh Chauhan
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import {
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useReducer,
} from "react";
// Not "@/lib": the docs site compiles this file too, and "@" is its own there.
import {
  type DownloadPhase,
  downloadState,
  helpPhase,
  pressOutcome,
  READY,
  STARTED_MS,
} from "../../lib/download-state";

const PHASES = ["ready", "started", "offline"] as const;

const SPOKEN: Record<DownloadPhase, string> = {
  offline: "You are offline, so the download did not start.",
  ready: "",
  started: "Download started.",
};

/** One place that shows a different text per phase, as wide as the widest. */
function Swap({
  className,
  faces,
  named,
  phase,
  slot,
}: {
  className?: string;
  faces: Partial<Record<DownloadPhase, ReactNode>>;
  /** Part of the link's name, which stays the "ready" text throughout. */
  named?: boolean;
  phase: DownloadPhase;
  slot: string;
}) {
  const shown = faces[phase] ? phase : "ready";
  return (
    <span className={className} data-slot={slot}>
      {PHASES.map((face) =>
        faces[face] ? (
          <span
            aria-hidden={face !== (named ? "ready" : shown) || undefined}
            data-shown={face === shown ? "" : undefined}
            key={face}
          >
            {faces[face]}
          </span>
        ) : null
      )}
    </span>
  );
}

function Glyph() {
  return (
    <svg
      aria-hidden="true"
      data-part="glyph"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2.2"
      viewBox="0 0 24 24"
    >
      <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" data-part="tray" />
      <path d="M12 3v11M7.5 9.5L12 14l4.5-4.5" data-part="arrow" />
      <path d="M4.5 12.5l5 5L19.5 7" data-part="check" pathLength={1} />
      <path d="M12 5v9M12 19h.01" data-part="alert" />
    </svg>
  );
}

/**
 * The one download button of the website and the docs: a real link to the
 * file that says what the page truly knows. Ready, started, or offline. It
 * never shows progress, because a page cannot see a browser's download.
 *
 * Only the shape and the motion live here (download-button.css). Colours,
 * size and type come from the site's own class on it.
 */
export function DownloadButton({
  children,
  detail,
  href,
  icon,
  note,
  noteClassName,
  onClick,
  startedLabel = detail ? "Started" : "Download started",
  title,
  ...props
}: Omit<ComponentProps<"a">, "href"> & {
  /** A fact at the end of the button, such as the size. */
  detail?: ReactNode;
  href: string;
  /** Shown instead of the tray while the button is ready. */
  icon?: ReactNode;
  /**
   * What the file is, beside or under the button. Once a download was
   * started, "Download did not start?" with a plain link takes its place.
   */
  note?: ReactNode;
  noteClassName?: string;
  /** Takes the place of the detail, or else the label. Null: icon only. */
  startedLabel?: string | null;
}) {
  const [state, dispatch] = useReducer(downloadState, READY);
  const { phase, starts } = state;

  useEffect(() => {
    if (state.phase === "ready") {
      return;
    }
    if (state.phase === "offline") {
      const back = () => dispatch("online");
      window.addEventListener("online", back);
      return () => window.removeEventListener("online", back);
    }
    const timer = window.setTimeout(() => dispatch("settled"), STARTED_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Handled on the way down (onClickCapture), before any other script on the
  // page. The visit counter also listens on the document, stops a click that
  // leads to another host and goes there itself. Whichever script loaded first
  // would otherwise win: no "started", and a request while offline.
  const press = (event: MouseEvent<HTMLAnchorElement>) => {
    const outcome = pressOutcome(event, navigator.onLine);
    if (outcome === "offline") {
      // The link would leave the page for the browser's own error page.
      event.preventDefault();
      dispatch("offline");
      return;
    }
    onClick?.(event);
    if (outcome === "started" && !event.defaultPrevented) {
      dispatch("started");
    }
  };

  return (
    <>
      <a
        {...props}
        data-slot="download-button"
        data-state={phase}
        href={href}
        onClickCapture={press}
        title={phase === "offline" ? "You are offline" : title}
      >
        <span aria-hidden="true" data-slot="download-icon">
          {icon ? <span data-part="own">{icon}</span> : null}
          <Glyph key={starts} />
        </span>
        <Swap
          faces={{ ready: children, started: detail ? null : startedLabel }}
          named
          phase={phase}
          slot="download-label"
        />
        {detail ? (
          <Swap
            faces={{
              offline: "Offline",
              ready: detail,
              started: startedLabel,
            }}
            named
            phase={phase}
            slot="download-detail"
          />
        ) : null}
      </a>
      {note ? (
        <Swap
          className={noteClassName}
          faces={{
            offline: "You are offline. Connect and try again.",
            ready: note,
            started: (
              <>
                Download did not start?{" "}
                <a download={props.download} href={href} onClickCapture={press}>
                  Try again
                </a>
              </>
            ),
          }}
          phase={helpPhase(state)}
          slot="download-note"
        />
      ) : null}
      <output data-slot="download-status">{SPOKEN[phase]}</output>
    </>
  );
}
