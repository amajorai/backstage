"use client";

import {
  Mic,
  Monitor,
  Square,
  Video,
  AppWindow as WindowIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import "./record.css";
import { click as playClick } from "@/lib/sounds";
import { DOCS_URL } from "../content";
import { DrawCheck, SubtleNumber } from "../site/motion";
import { AppWindow, Segmented } from "./app-window";
import { Feature } from "./feature";

type Mode = "screen" | "window" | "region";
type Phase = "idle" | "count" | "rec" | "saved";

const MODES = [
  { id: "screen", label: "Screen", Icon: Monitor },
  { id: "window", label: "Window", Icon: WindowIcon },
  { id: "region", label: "Region", Icon: Square },
] as const;

const FRAME_RATES = [
  { id: "30", label: "30 fps" },
  { id: "60", label: "60 fps" },
] as const;

/** What each mode offers to record, as [name, kind, size]. */
const SOURCES: Record<Exclude<Mode, "region">, [string, string, string][]> = {
  screen: [
    ["Built-in display", "Main screen", "2560 x 1600"],
    ["Studio Display", "Second screen", "5120 x 2880"],
  ],
  window: [
    ["Pull request #212", "Browser", "1400 x 900"],
    ["release-notes.md", "Editor", "1200 x 800"],
    ["Northwind reports", "Browser", "1600 x 1000"],
  ],
};

const COUNT_FROM = 3;

/** A pretend recording: a countdown, a running clock, then "saved". */
function useRecorder() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [count, setCount] = useState(COUNT_FROM);
  const [secs, setSecs] = useState(0);

  useEffect(() => {
    if (phase === "count") {
      if (count === 0) {
        setPhase("rec");
        return;
      }
      const id = window.setTimeout(() => setCount((c) => c - 1), 700);
      return () => window.clearTimeout(id);
    }
    if (phase === "rec") {
      const id = window.setInterval(() => setSecs((s) => s + 1), 1000);
      return () => window.clearInterval(id);
    }
    if (phase === "saved") {
      const id = window.setTimeout(() => setPhase("idle"), 2600);
      return () => window.clearTimeout(id);
    }
  }, [phase, count]);

  return {
    phase,
    count,
    secs,
    start: () => {
      setCount(COUNT_FROM);
      setSecs(0);
      setPhase("count");
    },
    stop: () => setPhase("saved"),
  };
}

function SourceList({ mode }: { mode: Mode }) {
  const [picked, setPicked] = useState(0);
  if (mode === "region") {
    return (
      <div className="bh-rc-region">
        <span>1280 x 720</span>
      </div>
    );
  }
  return (
    <ul className="bh-rc-list">
      {SOURCES[mode].map(([name, kind, size], i) => (
        <li key={name}>
          <button
            data-on={picked === i ? "" : undefined}
            onClick={() => {
              playClick();
              setPicked(i);
            }}
            type="button"
          >
            <span className="bh-rc-tick">
              <DrawCheck checked={picked === i} size={13} />
            </span>
            <span className="bh-rc-name">
              <b>{name}</b>
              <small>{kind}</small>
            </span>
            <small>{size}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What covers the window while a recording counts in, runs and saves. */
function RecorderOverlay({ rec }: { rec: ReturnType<typeof useRecorder> }) {
  if (rec.phase === "count" && rec.count > 0) {
    return (
      <div className="bh-rc-over">
        <span className="bh-display bh-rc-count" key={rec.count}>
          {rec.count}
        </span>
      </div>
    );
  }
  if (rec.phase === "rec") {
    return (
      <div className="bh-rc-over bh-rc-over-clear">
        <div className="bh-rc-bar">
          <i />
          <b aria-live="polite">
            <SubtleNumber value={`0:${String(rec.secs).padStart(2, "0")}`} />
          </b>
          <button
            onClick={() => {
              playClick();
              rec.stop();
            }}
            type="button"
          >
            Stop
          </button>
        </div>
      </div>
    );
  }
  if (rec.phase === "saved") {
    return (
      <div className="bh-rc-over">
        <p className="bh-rc-saved t-toast-in">
          <DrawCheck checked size={18} />
          Saved to your gallery
        </p>
      </div>
    );
  }
  return null;
}

function Recorder() {
  const [mode, setMode] = useState<Mode>("window");
  const rec = useRecorder();

  return (
    <AppWindow className="bh-rc">
      <div className="bh-rc-grid">
        <div className="bh-rc-left">
          <h4>New recording</h4>
          <p className="bh-app-dim">Choose what to record, then press Start.</p>
          <Segmented onChange={setMode} options={MODES} value={mode} />
          <SourceList key={mode} mode={mode} />
        </div>
        <div className="bh-rc-right">
          <span aria-hidden="true" className="bh-rc-cam" />
          <span className="bh-rc-label">
            <Video aria-hidden="true" size={13} /> Camera
          </span>
          <span className="bh-app-pill">FaceTime HD Camera</span>
          <span className="bh-rc-label">
            <Mic aria-hidden="true" size={13} /> Microphone
          </span>
          <span className="bh-app-pill">MacBook Pro Microphone</span>
          <span className="bh-rc-label">Frame rate</span>
          <Segmented fit options={FRAME_RATES} value="60" />
        </div>
      </div>
      <div className="bh-rc-foot">
        <span className="bh-app-dim">
          Camera and microphone are on only while you record. Nothing leaves
          your computer.
        </span>
        <button
          className="bh-rc-start"
          disabled={rec.phase !== "idle"}
          onClick={() => {
            playClick();
            rec.start();
          }}
          type="button"
        >
          <i /> Start recording
        </button>
      </div>
      <RecorderOverlay rec={rec} />
    </AppWindow>
  );
}

export function RecordSection() {
  return (
    <Feature
      cast="rec"
      demo={<Recorder />}
      eyebrow="Record"
      guide={{
        href: `${DOCS_URL}/docs/record/screen-recording`,
        label: "Read the recording guide",
      }}
      hint="Press Start recording to try it."
      id="record"
      lead="Pick a screen, a window or a region. Add your camera and microphone, press Start, and the take lands in your gallery ready to edit."
      number="01"
      points={[
        "Screen, window or any region",
        "Camera bubble and microphone",
        "Every click is tracked for automatic zooms later",
      ]}
      tint="var(--c-red)"
      title="Record the take."
    />
  );
}
