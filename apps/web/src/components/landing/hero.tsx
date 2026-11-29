"use client";

import { type MotionValue, useMotionValueEvent, useSpring } from "motion/react";
import {
  type PointerEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  click as playClick,
  switchOff as playSwitchOff,
  switchOn as playSwitchOn,
} from "@/lib/sounds";
import { PRICE } from "./content";
import {
  ACTS,
  CHECKOUT_URL,
  Reveal,
  useMediaQuery,
  usePrefersReducedMotion,
} from "./kit";

// ─── Curtains ─────────────────────────────────────────────────────────
// Each curtain is a row of pleats. `p` runs from 0 (drawn shut) to 1 (tied
// back): the top stays on the rail while the tie pulls the cloth to the wall,
// so the pleats gather the way real ones do.

interface CurtainShape {
  /** How far the open curtain still reaches along the rail, 0 to 100. */
  top: number;
  /** Width of the bunch at the tie-back. */
  tie: number;
  /** Width at the floor. */
  hem: number;
  /** Height of the tie-back, 0 to 100. */
  tieY: number;
}

const SHAPE_WIDE: CurtainShape = { top: 56, tie: 15, hem: 23, tieY: 46 };
const SHAPE_NARROW: CurtainShape = { top: 50, tie: 18, hem: 26, tieY: 38 };
const PLEATS = 10;
const PLEAT_KEYS = Array.from({ length: PLEATS }, (_, i) => `pleat-${i}`);
const TONES = [
  { top: "#4a0613", mid: "#96102a", low: "#5e0919" },
  { top: "#5e0919", mid: "#c41c36", low: "#7a0e22" },
  { top: "#6c0b1d", mid: "#de3049", low: "#8d1128" },
  { top: "#530715", mid: "#ad1530", low: "#6a0b1c" },
];

interface Edge {
  t: number;
  m: number;
  h: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

function edgeAt(f: number, p: number, s: CurtainShape, shift = 0): Edge {
  const shut = 100 * f;
  return {
    t: shut + (s.top * f - shut) * p + shift,
    m: shut + (s.tie * f - shut) * p + shift,
    h: shut + (s.hem * f - shut) * p + shift,
  };
}

function down(e: Edge, y: number): string {
  return `C${round(e.t)} ${round(y * 0.5)} ${round(e.t + (e.m - e.t) * 0.5)} ${round(y * 0.88)} ${round(e.m)} ${y} C${round(e.m + (e.h - e.m) * 0.7)} ${y + 9} ${round(e.h)} ${y + 20} ${round(e.h)} 100`;
}

function up(e: Edge, y: number): string {
  return `C${round(e.h)} ${y + 20} ${round(e.m + (e.h - e.m) * 0.7)} ${y + 9} ${round(e.m)} ${y} C${round(e.t + (e.m - e.t) * 0.5)} ${round(y * 0.88)} ${round(e.t)} ${round(y * 0.5)} ${round(e.t)} 0`;
}

function ribbon(a: Edge, b: Edge, y: number): string {
  return `M${round(a.t)} 0 ${down(a, y)} L${round(b.h)} 100 ${up(b, y)} Z`;
}

function curtainPaths(p: number, s: CurtainShape) {
  const pleats: string[] = [];
  for (let i = 0; i < PLEATS; i++) {
    pleats.push(
      ribbon(
        edgeAt(i / PLEATS, p, s, i === 0 ? -2 : 0),
        edgeAt((i + 1) / PLEATS, p, s),
        s.tieY
      )
    );
  }
  const outer = edgeAt(1, p, s);
  const end = round(outer.m + 0.8);
  return {
    pleats,
    shade: ribbon(outer, edgeAt(1, p, s, 4.5), s.tieY),
    band: `M-2 ${s.tieY - 0.9} H${end} Q${end + 1.6} ${s.tieY} ${end} ${s.tieY + 0.9} H-2 Z`,
    tassel: `M${round(end - 3)} ${s.tieY + 0.9} h2.2 l0.9 6.2 h-4 z`,
    tie: Math.min(1, Math.max(0, (p - 0.7) / 0.3)),
  };
}

function CurtainSide({
  side,
  uid,
  paths,
  svgRef,
}: {
  side: "left" | "right";
  uid: string;
  paths: ReturnType<typeof curtainPaths>;
  svgRef: React.RefObject<SVGSVGElement | null>;
}) {
  return (
    <svg
      aria-hidden="true"
      className={`bs-curtain bs-curtain-${side}`}
      preserveAspectRatio="none"
      ref={svgRef}
      viewBox="0 0 100 100"
    >
      <defs>
        {TONES.map((tone, i) => (
          <linearGradient
            gradientUnits="userSpaceOnUse"
            id={`${uid}-${side}-${i}`}
            key={tone.mid}
            x1="0"
            x2="0"
            y1="0"
            y2="100"
          >
            <stop offset="0" stopColor={tone.top} />
            <stop offset="0.2" stopColor={tone.mid} />
            <stop offset="0.74" stopColor={tone.mid} />
            <stop offset="1" stopColor={tone.low} />
          </linearGradient>
        ))}
      </defs>
      <path d={paths.shade} data-shade fill="rgb(0 0 0 / 0.42)" />
      {PLEAT_KEYS.map((key, i) => (
        <path
          d={paths.pleats[i]}
          data-pleat
          fill={`url(#${uid}-${side}-${i % TONES.length})`}
          key={key}
          stroke="#3d0410"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <g
        data-tie
        stroke="#7a5216"
        strokeWidth="1"
        style={{ opacity: paths.tie }}
      >
        <path
          d={paths.tassel}
          fill="#c9973f"
          vectorEffect="non-scaling-stroke"
        />
        <path d={paths.band} fill="#ecbc60" vectorEffect="non-scaling-stroke" />
      </g>
    </svg>
  );
}

export function Curtains({
  progress,
  narrow,
}: {
  progress: MotionValue<number>;
  narrow: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const leftRef = useRef<SVGSVGElement>(null);
  const rightRef = useRef<SVGSVGElement>(null);
  const shape = narrow ? SHAPE_NARROW : SHAPE_WIDE;

  const apply = useCallback(
    (p: number) => {
      const next = curtainPaths(p, shape);
      for (const svg of [leftRef.current, rightRef.current]) {
        if (!svg) {
          continue;
        }
        const pleats = svg.querySelectorAll("[data-pleat]");
        for (let i = 0; i < pleats.length; i++) {
          pleats[i].setAttribute("d", next.pleats[i]);
        }
        svg.querySelector("[data-shade]")?.setAttribute("d", next.shade);
        const tie = svg.querySelector<SVGGElement>("[data-tie]");
        if (tie) {
          tie.style.opacity = String(next.tie);
          tie.children[0]?.setAttribute("d", next.tassel);
          tie.children[1]?.setAttribute("d", next.band);
        }
      }
    },
    [shape]
  );

  useMotionValueEvent(progress, "change", apply);

  useEffect(() => {
    apply(progress.get());
  }, [apply, progress]);

  // Drawn shut on the server; the effect above takes over on the client.
  const paths = curtainPaths(0, SHAPE_WIDE);

  return (
    <>
      <CurtainSide paths={paths} side="left" svgRef={leftRef} uid={uid} />
      <CurtainSide paths={paths} side="right" svgRef={rightRef} uid={uid} />
    </>
  );
}

// ─── Valance ──────────────────────────────────────────────────────────
const SWAGS = 9;
const VALANCE_W = 1200;
const SWAG_W = VALANCE_W / SWAGS;
const VALANCE_FOLDS = Array.from({ length: 48 }, (_, i) => (i + 0.5) * 25);

function swagEdge(): string {
  let d = "";
  for (let k = SWAGS - 1; k >= 0; k--) {
    d += ` Q${round(k * SWAG_W + SWAG_W / 2)} 122 ${round(k * SWAG_W)} 50`;
  }
  return d;
}

const SWAG_EDGE = swagEdge();

export function Valance() {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg
      aria-hidden="true"
      className="bs-valance"
      preserveAspectRatio="none"
      viewBox="0 0 1200 100"
    >
      <defs>
        <linearGradient id={`${uid}-v`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#2c040c" />
          <stop offset="0.55" stopColor="#8f0f24" />
          <stop offset="1" stopColor="#6a0a1b" />
        </linearGradient>
        <clipPath id={`${uid}-c`}>
          <path d={`M0 0 H${VALANCE_W} V50${SWAG_EDGE} Z`} />
        </clipPath>
      </defs>
      <path
        d={`M0 0 H${VALANCE_W} V50${SWAG_EDGE} Z`}
        fill={`url(#${uid}-v)`}
      />
      <g clipPath={`url(#${uid}-c)`}>
        {VALANCE_FOLDS.map((x) => (
          <path
            d={`M${x} 0 V100`}
            key={x}
            stroke="rgb(0 0 0 / 0.2)"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </g>
      <path
        d={`M${VALANCE_W} 50${SWAG_EDGE}`}
        fill="none"
        stroke="#ecbc60"
        strokeWidth="3"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

// ─── Hero ─────────────────────────────────────────────────────────────
export function Hero({ onDownload }: { onDownload: () => void }) {
  const reduced = usePrefersReducedMotion();
  const narrow = useMediaQuery("(max-width: 720px)");
  const progress = useSpring(0, { stiffness: 46, damping: 13 });
  const [open, setOpen] = useState(false);
  const [touched, setTouched] = useState(false);
  const stageRef = useRef<HTMLElement>(null);
  const embroideryRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = window.setTimeout(() => setOpen(true), 700);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    const target = open ? 1 : 0;
    if (reduced) {
      progress.jump(target);
    } else {
      progress.set(target);
    }
  }, [open, reduced, progress]);

  useMotionValueEvent(progress, "change", (p) => {
    const el = embroideryRef.current;
    if (el) {
      el.style.opacity = String(Math.min(1, Math.max(0, 1 - p * 2.6)));
    }
  });

  const followSpot = (event: PointerEvent<HTMLElement>) => {
    const el = stageRef.current;
    if (!el || event.pointerType === "touch") {
      return;
    }
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--sx", `${event.clientX - rect.left}px`);
    el.style.setProperty("--sy", `${event.clientY - rect.top}px`);
  };

  const pullRope = () => {
    if (open) {
      playSwitchOff();
    } else {
      playSwitchOn();
    }
    setTouched(true);
    setOpen(!open);
  };

  return (
    <section
      className="bs-hero bs-on-stage"
      onPointerMove={followSpot}
      ref={stageRef}
    >
      <noscript>
        <style>{".bs-curtain,.bs-embroidery{display:none}"}</style>
      </noscript>
      <div aria-hidden="true" className="bs-backdrop" />
      <div aria-hidden="true" className="bs-floor" />
      <div aria-hidden="true" className="bs-spot" />

      <div className="bs-hero-copy" inert={touched && !open}>
        <span className="bs-label bs-hero-label">A Major presents</span>
        <h1 className="bs-display">
          Every show is made <em>backstage.</em>
        </h1>
        <p className="bs-hero-sub">
          One desktop studio for the whole production. Record your screen, cut
          the video, design the artwork, and hand the busywork to AI agents that
          use the same tools you do. It runs on your machine and you pay once.
        </p>
        <div className="bs-hero-cta">
          <a
            className="bs-btn bs-btn-primary bs-btn-lg"
            data-polar-checkout
            data-polar-checkout-theme="dark"
            href={CHECKOUT_URL}
            onClick={playClick}
          >
            Get your ticket · ${PRICE}
          </a>
          <button
            className="bs-btn bs-btn-ghost bs-btn-lg"
            onClick={onDownload}
            type="button"
          >
            Download free
          </button>
        </div>
        <span className="bs-label bs-hero-note">
          Mac, Windows and Linux · Open source · No subscription
        </span>
      </div>

      <nav
        aria-label="The four acts"
        className="bs-flats"
        inert={touched && !open}
      >
        {ACTS.map((act) => (
          <a
            className={`bs-flat ${act.cls}`}
            href={`#${act.id}`}
            key={act.id}
            onClick={playClick}
          >
            <span className="bs-label bs-flat-no">Act {act.no}</span>
            <span className="bs-flat-name">{act.name}</span>
            <span className="bs-flat-role">{act.role}</span>
          </a>
        ))}
      </nav>

      <Curtains narrow={narrow} progress={progress} />
      <div aria-hidden="true" className="bs-embroidery" ref={embroideryRef}>
        <span className="bs-label">A Major presents</span>
        <span className="bs-display">Backstage</span>
      </div>
      <Valance />

      <button
        aria-label={open ? "Close the curtains" : "Open the curtains"}
        aria-pressed={!open}
        className="bs-rope"
        data-pulled={open ? undefined : ""}
        onClick={pullRope}
        type="button"
      >
        <span className="bs-rope-cord" />
        <span className="bs-rope-knob" />
        <span className="bs-rope-tassel" />
        <span className="bs-label bs-rope-word">Pull</span>
      </button>
    </section>
  );
}

// ─── Programme ────────────────────────────────────────────────────────
const AFTER_THE_ACTS = [
  {
    href: "#house-rules",
    no: "Interval",
    name: "House rules",
    role: "How it treats you",
  },
  {
    href: "#tickets",
    no: "Box office",
    name: "Tickets",
    role: "One price, once",
  },
] as const;

export function Programme() {
  return (
    <section className="bs-section" id="programme">
      <div className="bs-wrap bs-programme">
        <Reveal>
          <span className="bs-label" style={{ color: "var(--brass)" }}>
            Tonight&apos;s programme
          </span>
          <h2 className="bs-display">The audience sees ninety seconds.</h2>
          <p className="bs-lead">
            You see the forty takes, the timeline, and the six versions of the
            thumbnail. Backstage is the app for that part: one window where you
            record, cut and design, with agents on call for the repetitive bits.
          </p>
        </Reveal>
        <Reveal delay={120}>
          <ol className="bs-bill">
            {ACTS.map((act) => (
              <li className={act.cls} key={act.id}>
                <a href={`#${act.id}`} onClick={playClick}>
                  <span className="bs-label bs-bill-no">Act {act.no}</span>
                  <span className="bs-bill-name">{act.name}</span>
                  <span aria-hidden="true" className="bs-bill-dots" />
                  <span className="bs-bill-role">{act.role}</span>
                </a>
              </li>
            ))}
            {AFTER_THE_ACTS.map((row) => (
              <li key={row.href}>
                <a href={row.href} onClick={playClick}>
                  <span className="bs-label bs-bill-no">{row.no}</span>
                  <span className="bs-bill-name">{row.name}</span>
                  <span aria-hidden="true" className="bs-bill-dots" />
                  <span className="bs-bill-role">{row.role}</span>
                </a>
              </li>
            ))}
          </ol>
        </Reveal>
      </div>
    </section>
  );
}
