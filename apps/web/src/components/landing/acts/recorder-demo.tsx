"use client";

import { AppWindow, Crop, Mic, Monitor, Video } from "lucide-react";
import { useEffect, useState } from "react";
import { click as playClick, success as playSuccess } from "@/lib/sounds";

// ─── Act I: the recorder ──────────────────────────────────────────────
type Source = "screen" | "window" | "area";
type Phase = "idle" | "count" | "live" | "saved";

const SOURCES = [
  { id: "screen", label: "Screen", Icon: Monitor },
  { id: "window", label: "Window", Icon: AppWindow },
  { id: "area", label: "Area", Icon: Crop },
] as const;

const MAX_TAKE_SECONDS = 30;

export function RecorderDemo() {
  const [source, setSource] = useState<Source>("window");
  const [camera, setCamera] = useState(true);
  const [mic, setMic] = useState(true);
  const [phase, setPhase] = useState<Phase>("idle");
  const [count, setCount] = useState(3);
  const [seconds, setSeconds] = useState(0);
  const [take, setTake] = useState(1);

  useEffect(() => {
    if (phase === "count") {
      const id = window.setTimeout(() => {
        if (count > 1) {
          setCount(count - 1);
        } else {
          setSeconds(0);
          setPhase("live");
        }
      }, 750);
      return () => window.clearTimeout(id);
    }
    if (phase === "live") {
      const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
      return () => window.clearInterval(id);
    }
  }, [phase, count]);

  useEffect(() => {
    if (phase === "live" && seconds >= MAX_TAKE_SECONDS) {
      setPhase("saved");
    }
  }, [phase, seconds]);

  const press = () => {
    if (phase === "live") {
      playSuccess();
      setPhase("saved");
      return;
    }
    if (phase === "count") {
      setPhase("idle");
      return;
    }
    playClick();
    if (phase === "saved") {
      setTake(take + 1);
    }
    setCount(3);
    setPhase("count");
  };

  const live = phase === "live";
  const sourceLabel = SOURCES.find((s) => s.id === source)?.label ?? "";

  return (
    <div className="bs-demo">
      <div className="bs-demo-top">
        <span className="bs-label">Recorder · Take {take}</span>
        <span className="bs-label bs-onair" data-on={live ? "" : undefined}>
          On air
        </span>
      </div>
      <div className="bs-desk">
        <div className="bs-win bs-win-a">
          <div className="bs-win-bar">
            <i />
            <i />
            <i />
          </div>
          <div className="bs-win-body">
            <div className="bs-sk">
              <i />
              <i style={{ width: "70%" }} />
              <i />
              <i style={{ width: "50%" }} />
            </div>
            <div className="bs-sk">
              <i className="bs-sk-hero" />
              <i />
              <i style={{ width: "80%" }} />
              <i style={{ width: "60%" }} />
            </div>
          </div>
        </div>
        <div className="bs-win bs-win-b">
          <div className="bs-win-bar">
            <i />
            <i />
            <i />
          </div>
          <div className="bs-sk">
            <i />
            <i style={{ width: "60%" }} />
            <i style={{ width: "85%" }} />
            <i style={{ width: "40%" }} />
          </div>
        </div>

        <div
          className="bs-sel"
          data-live={live ? "" : undefined}
          data-source={source}
        >
          <span className="bs-label bs-sel-tag">
            {live ? "Recording" : sourceLabel}
          </span>
        </div>

        <div className="bs-cam" data-on={camera ? "" : undefined}>
          <svg aria-hidden="true" viewBox="0 0 40 40">
            <path d="M3 44c0-11 7-17 17-17s17 6 17 17z" fill="#3b2330" />
            <circle cx="20" cy="15" fill="#3b2330" r="8.5" />
          </svg>
        </div>

        {phase === "count" ? (
          <div className="bs-count bs-display">
            <span key={count}>{count}</span>
          </div>
        ) : null}

        {phase === "saved" ? (
          <output className="bs-saved">
            Take {take} is in your gallery
            <a href="#act-2">Cut it</a>
          </output>
        ) : null}

        <div className="bs-recbar">
          {live ? (
            <span className="bs-label bs-timer">
              0:{String(seconds).padStart(2, "0")}
            </span>
          ) : (
            <>
              {SOURCES.map(({ id, label, Icon }) => (
                <button
                  aria-label={label}
                  aria-pressed={source === id}
                  className="bs-chip"
                  key={id}
                  onClick={() => {
                    playClick();
                    setSource(id);
                  }}
                  type="button"
                >
                  <Icon aria-hidden="true" size={14} />
                  <span>{label}</span>
                </button>
              ))}
              <i className="bs-recbar-sep" />
              <button
                aria-label="Camera"
                aria-pressed={camera}
                className="bs-chip"
                onClick={() => {
                  playClick();
                  setCamera(!camera);
                }}
                type="button"
              >
                <Video aria-hidden="true" size={14} />
              </button>
              <button
                aria-label="Microphone"
                aria-pressed={mic}
                className="bs-chip"
                onClick={() => {
                  playClick();
                  setMic(!mic);
                }}
                type="button"
              >
                <Mic aria-hidden="true" size={14} />
                {mic ? (
                  <em aria-hidden="true" className="bs-meter">
                    <i />
                    <i />
                    <i />
                  </em>
                ) : null}
              </button>
            </>
          )}
          <button
            aria-label={live ? "Stop recording" : "Start recording"}
            className="bs-rec"
            data-live={live ? "" : undefined}
            onClick={press}
            type="button"
          />
        </div>
      </div>
    </div>
  );
}
