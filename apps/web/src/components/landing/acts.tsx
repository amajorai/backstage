"use client";

import {
  AppWindow,
  Crop,
  Eraser,
  Eye,
  EyeOff,
  Mic,
  Monitor,
  MousePointer2,
  Pause,
  Play,
  Video,
  ZoomIn,
} from "lucide-react";
import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { click as playClick, success as playSuccess } from "@/lib/sounds";
import { ACTS, Reveal, usePrefersReducedMotion } from "./kit";

// ─── Act frame ────────────────────────────────────────────────────────
function Act({
  index,
  flip,
  direction,
  lead,
  points,
  tryLine,
  extra,
  onStage = true,
  children,
}: {
  index: number;
  flip?: boolean;
  direction: string;
  lead: string;
  points: string[];
  tryLine: string;
  extra?: ReactNode;
  onStage?: boolean;
  children: ReactNode;
}) {
  const act = ACTS[index];
  return (
    <section
      className={`bs-act ${act.cls}`}
      data-flip={flip ? "" : undefined}
      id={act.id}
    >
      <div className="bs-wrap bs-act-grid">
        <Reveal className="bs-act-copy">
          <header className="bs-act-head">
            <span aria-hidden="true" className="bs-numeral">
              {act.no}
            </span>
            <span className="bs-label bs-act-no">
              Act {act.no} · {act.role}
            </span>
            <h2 className="bs-display bs-act-title">{act.name}</h2>
          </header>
          <p className="bs-direction">{direction}</p>
          <p className="bs-lead">{lead}</p>
          {extra}
          <ul className="bs-points">
            {points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
          <span className="bs-label bs-try">{tryLine}</span>
        </Reveal>
        <Reveal className={onStage ? "bs-on-stage" : undefined} delay={140}>
          {children}
        </Reveal>
      </div>
    </section>
  );
}

// ─── Act I: the recorder ──────────────────────────────────────────────
type Source = "screen" | "window" | "area";
type Phase = "idle" | "count" | "live" | "saved";

const SOURCES = [
  { id: "screen", label: "Screen", Icon: Monitor },
  { id: "window", label: "Window", Icon: AppWindow },
  { id: "area", label: "Area", Icon: Crop },
] as const;

const MAX_TAKE_SECONDS = 30;

function RecorderDemo() {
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

// ─── Act II: the cut ──────────────────────────────────────────────────
const CUT_SECONDS = 8;
const CUT_MS = CUT_SECONDS * 1000;
const ZOOMS = [
  { from: 0.14, to: 0.4, x: 46, y: 32 },
  { from: 0.56, to: 0.86, x: 84, y: 58 },
];
const CURSOR_PATH = [
  { t: 0, x: 22, y: 80 },
  { t: 0.14, x: 46, y: 32 },
  { t: 0.4, x: 52, y: 42 },
  { t: 0.56, x: 84, y: 58 },
  { t: 0.86, x: 78, y: 68 },
  { t: 1, x: 22, y: 80 },
];
const CLICKS = [0.14, 0.56];
const BACKDROPS = [
  { id: "velvet", label: "Velvet", style: { background: "#c21a34" } },
  {
    id: "gels",
    label: "Gels",
    style: {
      background: "var(--gels)",
      backgroundSize: "400% 100%",
      backgroundPosition: "88% 0",
    },
  },
  { id: "dusk", label: "Dusk", style: { background: "#16365a" } },
  { id: "paper", label: "Paper", style: { background: "#f1e6cf" } },
  { id: "ink", label: "Ink", style: { background: "#2d2126" } },
] as const;

const smooth = (u: number) => {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
};

function cursorAt(t: number, glide: boolean) {
  let a = CURSOR_PATH[0];
  let b = CURSOR_PATH[1];
  for (let i = 0; i < CURSOR_PATH.length - 1; i++) {
    if (t >= CURSOR_PATH[i].t) {
      a = CURSOR_PATH[i];
      b = CURSOR_PATH[i + 1];
    }
  }
  const raw = (t - a.t) / (b.t - a.t);
  const u = glide ? smooth(raw) : raw;
  let x = a.x + (b.x - a.x) * u;
  let y = a.y + (b.y - a.y) * u;
  if (!glide) {
    x += Math.sin(t * 190) * 1.5 + Math.sin(t * 71) * 1.1;
    y += Math.cos(t * 163) * 1.9;
  }
  return { x, y };
}

function zoomAt(t: number) {
  const ramp = 0.06;
  for (const zoom of ZOOMS) {
    if (t >= zoom.from && t <= zoom.to) {
      const k =
        smooth((t - zoom.from) / ramp) *
        (1 - smooth((t - zoom.to + ramp) / ramp));
      return { scale: 1 + 0.8 * k, x: zoom.x, y: zoom.y };
    }
  }
  return { scale: 1, x: 50, y: 50 };
}

function clickAt(t: number) {
  for (const at of CLICKS) {
    if (t >= at && t < at + 0.07) {
      return (t - at) / 0.07;
    }
  }
  return 1;
}

function CutDemo() {
  const reduced = usePrefersReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const time = useRef(0.2);
  const state = useRef({ playing: true, zoom: true, glide: true, seen: false });

  const [backdrop, setBackdrop] = useState<string>("velvet");
  const [padding, setPadding] = useState(52);
  const [corners, setCorners] = useState(54);
  const [shadow, setShadow] = useState(70);
  const [zoom, setZoom] = useState(true);
  const [glide, setGlide] = useState(true);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    state.current.zoom = zoom;
    state.current.glide = glide;
    state.current.playing = playing && !reduced;
  }, [zoom, glide, playing, reduced]);

  const paint = useCallback(() => {
    const el = rootRef.current;
    if (!el) {
      return;
    }
    const t = time.current;
    const cursor = cursorAt(t, state.current.glide);
    const lens = state.current.zoom ? zoomAt(t) : { scale: 1, x: 50, y: 50 };
    el.style.setProperty("--t", t.toFixed(4));
    el.style.setProperty("--cx", `${cursor.x.toFixed(2)}%`);
    el.style.setProperty("--cy", `${cursor.y.toFixed(2)}%`);
    el.style.setProperty("--zoom", lens.scale.toFixed(3));
    el.style.setProperty("--ox", `${lens.x}%`);
    el.style.setProperty("--oy", `${lens.y}%`);
    el.style.setProperty("--click", clickAt(t).toFixed(3));
    if (clockRef.current) {
      clockRef.current.textContent = `0:0${Math.floor(t * CUT_SECONDS)} / 0:0${CUT_SECONDS}`;
    }
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) {
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      state.current.seen = entries.some((entry) => entry.isIntersecting);
    });
    observer.observe(el);

    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const delta = Math.min(64, now - last);
      last = now;
      if (state.current.seen && state.current.playing) {
        time.current = (time.current + delta / CUT_MS) % 1;
      }
      if (state.current.seen) {
        paint();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [paint]);

  const seek = (event: PointerEvent<HTMLDivElement>) => {
    if (event.type === "pointermove" && event.buttons === 0) {
      return;
    }
    if (event.type === "pointerdown") {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const t = (event.clientX - rect.left) / rect.width;
    time.current = Math.min(0.999, Math.max(0, t));
    paint();
  };

  const vars = {
    "--pad": `${(3 + padding * 0.13).toFixed(2)}%`,
    "--rad": `${(corners * 0.26).toFixed(1)}px`,
    "--shd": (shadow / 100).toFixed(2),
  } as CSSProperties;

  return (
    <div className="bs-demo bs-cut" ref={rootRef} style={vars}>
      <div className="bs-cut-main">
        <div className="bs-cut-canvas" data-bg={backdrop}>
          <div className="bs-cut-shot">
            <div className="bs-cut-zoom">
              <div className="bs-cut-ui">
                <div className="bs-cut-side">
                  <i />
                  <i style={{ width: "70%" }} />
                  <i />
                  <i style={{ width: "55%" }} />
                  <i style={{ width: "80%" }} />
                </div>
                <div className="bs-cut-body">
                  <b />
                  <b />
                  <b />
                  <b />
                  <b />
                  <b />
                  <i />
                  <i style={{ width: "62%" }} />
                </div>
              </div>
              <span className="bs-click" />
              <svg aria-hidden="true" className="bs-cursor" viewBox="0 0 15 20">
                <path
                  d="M1.2 1.2v14.6l3.9-3.5 2.6 5.9 2.5-1.1-2.6-5.8h5.2z"
                  fill="#111"
                  stroke="#fff"
                  strokeLinejoin="round"
                  strokeWidth="1.4"
                />
              </svg>
            </div>
          </div>
        </div>
        <div className="bs-timeline">
          <div className="bs-tl-row">
            <button
              className="bs-chip"
              onClick={() => {
                playClick();
                setPlaying(!playing);
              }}
              type="button"
            >
              {playing ? (
                <Pause aria-hidden="true" size={13} />
              ) : (
                <Play aria-hidden="true" size={13} />
              )}
              {playing ? "Pause" : "Play"}
            </button>
            <span className="bs-label bs-tl-time" ref={clockRef}>
              0:01 / 0:08
            </span>
          </div>
          <div
            className="bs-tl-tracks"
            onPointerDown={seek}
            onPointerMove={seek}
          >
            <div className="bs-track">
              <span className="bs-clip" style={{ left: 0, width: "51.4%" }} />
              <span className="bs-clip" style={{ left: "52.4%", right: 0 }} />
            </div>
            <div
              className="bs-track bs-track-zoom"
              data-off={zoom ? undefined : ""}
            >
              {ZOOMS.map((segment) => (
                <span
                  className="bs-zoomseg"
                  key={segment.from}
                  style={{
                    left: `${segment.from * 100}%`,
                    width: `${(segment.to - segment.from) * 100}%`,
                  }}
                />
              ))}
            </div>
            <span className="bs-playhead" />
          </div>
        </div>
      </div>

      <div className="bs-inspector">
        <div className="bs-field">
          <span className="bs-label" id="bs-backdrop-label">
            Background
          </span>
          <div
            aria-labelledby="bs-backdrop-label"
            className="bs-swatches"
            role="radiogroup"
          >
            {BACKDROPS.map((option) => (
              // biome-ignore lint/a11y/useSemanticElements: colour swatches read better as buttons than as native radios
              <button
                aria-checked={backdrop === option.id}
                aria-label={option.label}
                className="bs-swatch"
                key={option.id}
                onClick={() => {
                  playClick();
                  setBackdrop(option.id);
                }}
                role="radio"
                style={option.style}
                type="button"
              />
            ))}
          </div>
        </div>
        <label className="bs-field">
          <span className="bs-label">Padding</span>
          <input
            className="bs-range"
            max={100}
            min={0}
            onChange={(e) => setPadding(Number(e.target.value))}
            type="range"
            value={padding}
          />
        </label>
        <label className="bs-field">
          <span className="bs-label">Corners</span>
          <input
            className="bs-range"
            max={100}
            min={0}
            onChange={(e) => setCorners(Number(e.target.value))}
            type="range"
            value={corners}
          />
        </label>
        <label className="bs-field">
          <span className="bs-label">Shadow</span>
          <input
            className="bs-range"
            max={100}
            min={0}
            onChange={(e) => setShadow(Number(e.target.value))}
            type="range"
            value={shadow}
          />
        </label>
        <div className="bs-toggles">
          <button
            aria-pressed={zoom}
            className="bs-chip"
            onClick={() => {
              playClick();
              setZoom(!zoom);
            }}
            type="button"
          >
            <ZoomIn aria-hidden="true" size={14} />
            Auto zoom
          </button>
          <button
            aria-pressed={glide}
            className="bs-chip"
            onClick={() => {
              playClick();
              setGlide(!glide);
            }}
            type="button"
          >
            <MousePointer2 aria-hidden="true" size={14} />
            Smooth cursor
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Act III: the poster ──────────────────────────────────────────────
const LAYERS = [
  { id: "title", name: "Title" },
  { id: "badge", name: "Sticker" },
  { id: "subject", name: "Subject" },
  { id: "back", name: "Backdrop" },
] as const;

type LayerId = (typeof LAYERS)[number]["id"];

const EXPORTS = ["PNG", "JPEG", "WebP", "GIF", "APNG"];

function PosterDemo() {
  const [selected, setSelected] = useState<LayerId>("subject");
  const [hidden, setHidden] = useState<Partial<Record<LayerId, boolean>>>({});
  const [apart, setApart] = useState(42);
  const [cut, setCut] = useState(false);

  const layerProps = (id: LayerId, z: number) => ({
    "aria-label": `Select the ${LAYERS.find((l) => l.id === id)?.name ?? id} layer`,
    "data-hidden": hidden[id] ? "" : undefined,
    "data-selected": selected === id ? "" : undefined,
    onClick: () => setSelected(id),
    style: { "--z": z } as CSSProperties,
    tabIndex: -1,
    type: "button" as const,
  });

  return (
    <div className="bs-demo bs-poster-demo">
      <div className="bs-poster-stage">
        <div
          className="bs-poster"
          style={{ "--x": (apart / 100).toFixed(2) } as CSSProperties}
        >
          <button
            className="bs-layer bs-layer-back"
            {...layerProps("back", 0)}
          />
          <button
            className="bs-layer bs-layer-subject"
            data-cut={cut ? "" : undefined}
            {...layerProps("subject", 1)}
          >
            <span className="bs-photo-room" />
            <span className="bs-scan" />
            <svg
              aria-hidden="true"
              preserveAspectRatio="xMidYMax meet"
              viewBox="0 0 100 120"
            >
              <path d="M6 121c0-27 17-41 44-41s44 14 44 41z" fill="#15324a" />
              <path d="M40 66h20v17c0 7-20 7-20 0z" fill="#d1906f" />
              <ellipse cx="50" cy="46" fill="#eab08c" rx="21" ry="25" />
              <path
                d="M28 46c-3-23 11-34 23-34 14 0 25 10 21 34-3-11-9-17-21-18-10 0-16 6-23 18z"
                fill="#2a1714"
              />
              <circle cx="42" cy="49" fill="#2a1714" r="2.3" />
              <circle cx="58" cy="49" fill="#2a1714" r="2.3" />
              <path
                d="M42 59q8 7 16 0"
                fill="none"
                stroke="#2a1714"
                strokeLinecap="round"
                strokeWidth="2.6"
              />
            </svg>
          </button>
          <button
            className="bs-layer bs-layer-badge bs-label"
            {...layerProps("badge", 2)}
          >
            Live
          </button>
          <button
            className="bs-layer bs-layer-title bs-display"
            {...layerProps("title", 3)}
          >
            Opening
            <span>night</span>
          </button>
        </div>
        <div className="bs-poster-foot bs-label">
          {EXPORTS.map((format) => (
            <span key={format}>{format}</span>
          ))}
        </div>
      </div>

      <div className="bs-layers">
        <div className="bs-field">
          <span className="bs-label">Layers</span>
          <ul className="bs-layer-list">
            {LAYERS.map((layer) => (
              <li
                className="bs-layer-row"
                data-hidden={hidden[layer.id] ? "" : undefined}
                data-selected={selected === layer.id ? "" : undefined}
                key={layer.id}
              >
                <button
                  aria-label={`${hidden[layer.id] ? "Show" : "Hide"} ${layer.name}`}
                  className="bs-layer-eye"
                  onClick={() => {
                    playClick();
                    setHidden({ ...hidden, [layer.id]: !hidden[layer.id] });
                  }}
                  type="button"
                >
                  {hidden[layer.id] ? (
                    <EyeOff aria-hidden="true" size={14} />
                  ) : (
                    <Eye aria-hidden="true" size={14} />
                  )}
                </button>
                <button
                  className="bs-layer-pick"
                  onClick={() => setSelected(layer.id)}
                  type="button"
                >
                  {layer.name}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <label className="bs-field">
          <span className="bs-label">Pull apart</span>
          <input
            className="bs-range"
            max={100}
            min={0}
            onChange={(e) => setApart(Number(e.target.value))}
            type="range"
            value={apart}
          />
        </label>
        <button
          aria-pressed={cut}
          className="bs-chip"
          onClick={() => {
            playClick();
            setSelected("subject");
            setCut(!cut);
          }}
          style={{ borderRadius: 10, justifyContent: "flex-start" }}
          type="button"
        >
          <Eraser aria-hidden="true" size={14} />
          {cut ? "Undo cutout" : "Cut out subject"}
        </button>
      </div>
    </div>
  );
}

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

function CrewNotes({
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

function CueSheet({ active, run }: { active: number; run: number }) {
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

// ─── The four acts ────────────────────────────────────────────────────
export function Acts() {
  const [note, setNote] = useState(0);
  const [run, setRun] = useState(0);

  return (
    <>
      <Act
        direction="Lights up on a desktop. Nothing is rehearsed."
        index={0}
        lead="Record the whole screen, one window, or just a corner of it. Add your camera and your voice. The recorder bar stays out of the shot."
        points={[
          "Screen, window or area",
          "Camera, microphone and system audio on separate tracks",
          "The cursor is recorded on its own track, so zooms and smoothing come later",
          "Every take lands in your gallery, ready to cut",
        ]}
        tryLine="Try it: pick a source, then press record"
      >
        <RecorderDemo />
      </Act>

      <Act
        direction="The same recording, now with a director."
        flip
        index={1}
        lead="Zooms follow your clicks. The cursor glides instead of twitching. Give the frame a background, some padding and a soft shadow, then trim the dull parts on the timeline."
        points={[
          "Automatic zooms on clicks, editable on their own track",
          "Cursor smoothing",
          "Backgrounds, padding, rounded corners and shadow",
          "Split, trim, undo and autosave",
          "Export runs on your machine",
        ]}
        tryLine="Try it: drag the sliders, switch the zoom off"
      >
        <CutDemo />
      </Act>

      <Act
        direction="Enter the thumbnail, centre stage."
        index={2}
        lead="A layer editor for thumbnails, posters and carousels. Cut out a subject in one click, generate a backdrop on your own Gemini key, and pull a clean still from any video."
        points={[
          "Real layers: group, lock, align and distribute",
          "Background removal on your device, with no upload",
          "AI backdrops on your own Gemini key",
          "Full-resolution stills from MP4 and MOV",
          "Export PNG, JPEG, WebP, GIF and APNG",
        ]}
        tryLine="Try it: pull the layers apart, cut out the subject"
      >
        <PosterDemo />
      </Act>

      <Act
        direction="A voice on the headset: standing by."
        extra={
          <CrewNotes
            active={note}
            onPick={(index) => {
              setNote(index);
              setRun(run + 1);
            }}
          />
        }
        flip
        index={3}
        lead="Backstage has a stage door for agents. Claude Code, anything built on the Claude Agent SDK, and Ryu can walk in and work the same tools you do. You give the note. They run the cues."
        onStage={false}
        points={[
          "One set of tools for recording, video and images",
          "A local connection on your own machine, locked with a token",
          "Works with Claude Code, the Claude Agent SDK and Ryu",
        ]}
        tryLine="Try it: give the crew a note"
      >
        <CueSheet active={note} run={run} />
      </Act>
    </>
  );
}
