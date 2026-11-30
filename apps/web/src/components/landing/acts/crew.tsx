"use client";

import { useEffect, useRef, useState } from "react";
import { click as playClick } from "@/lib/sounds";

// ─── Act IV: the crew ─────────────────────────────────────────────────
const NOTES = [
  {
    note: "Turn my last take into a 60 second demo.",
    cues: [
      "Open the last take in the editor",
      "Trim the dead air at both ends",
      "Add a zoom on every click",
      "Set the background and padding",
      "Export a 1080p MP4",
    ],
  },
  {
    note: "Make three thumbnails from the best frame.",
    cues: [
      "Pull the sharpest frame from the video",
      "Remove the background",
      "Generate three backdrops on your Gemini key",
      "Lay out the title on each one",
      "Save all three to the gallery",
    ],
  },
  {
    note: "Record the bug, then give me a GIF.",
    cues: [
      "Start recording the app window",
      "Stop when the error shows",
      "Cut to the last 20 seconds",
      "Export a GIF",
      "Hand the file back to the terminal",
    ],
  },
];

const CUE_WORDS = { standby: "Standby", go: "Go", done: "Done" } as const;

function cueState(index: number, step: number): keyof typeof CUE_WORDS {
  if (index < step) {
    return "done";
  }
  return index === step ? "go" : "standby";
}

export function CrewNotes({
  active,
  onPick,
}: {
  active: number;
  onPick: (index: number) => void;
}) {
  return (
    <div className="bs-notes">
      {NOTES.map((item, i) => (
        <button
          aria-pressed={active === i}
          className="bs-note"
          key={item.note}
          onClick={() => {
            playClick();
            onPick(i);
          }}
          type="button"
        >
          <span aria-hidden="true" className="bs-display bs-note-quote">
            “
          </span>
          {item.note}
        </button>
      ))}
    </div>
  );
}

export function CueSheet({ active, run }: { active: number; run: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [step, setStep] = useState(0);
  const { note, cues } = NOTES[active];

  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { threshold: 0.4 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // `run` changes on every pick, so picking the same note runs it again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: restart on each run
  useEffect(() => {
    setStep(0);
  }, [active, run]);

  useEffect(() => {
    if (!seen || step >= cues.length) {
      return;
    }
    const id = window.setTimeout(() => setStep(step + 1), 950);
    return () => window.clearTimeout(id);
  }, [seen, step, cues.length]);

  return (
    <div className="bs-book" ref={ref}>
      <div className="bs-book-head bs-label">
        <span>Cue sheet</span>
        <span>Example run</span>
      </div>
      <p className="bs-book-note">“{note}”</p>
      <ol className="bs-cues">
        {cues.map((cue, i) => {
          const status = cueState(i, step);
          return (
            <li className="bs-cue" data-state={status} key={cue}>
              <span className="bs-label bs-cue-no">Cue {i + 1}</span>
              <span>{cue}</span>
              <span className="bs-label bs-cue-state">{CUE_WORDS[status]}</span>
            </li>
          );
        })}
      </ol>
      <div className="bs-book-foot bs-label">
        <span>On headset</span>
        <b>Claude Code</b>
        <b>Claude Agent SDK</b>
        <b>Ryu</b>
      </div>
    </div>
  );
}
