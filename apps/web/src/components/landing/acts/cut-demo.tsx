"use client";

import { MousePointer2, Pause, Play, ZoomIn } from "lucide-react";
import {
  type CSSProperties,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { click as playClick } from "@/lib/sounds";
import { usePrefersReducedMotion } from "../kit";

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

export function CutDemo() {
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
