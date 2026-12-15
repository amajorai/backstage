import type { ReactNode } from "react";
import "./toolkit.css";
import { Reveal } from "../site/reveal";
import { Reel } from "./reel";

const INK = "var(--c-ink)";

/** A small screen to draw on: the frame every card picture starts from. */
function Screen({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden="true" className="bh-kit-pic" viewBox="0 0 240 140">
      <rect
        fill="var(--kit-screen)"
        height="120"
        rx="14"
        width="200"
        x="20"
        y="10"
      />
      {children}
    </svg>
  );
}

const PICTURES: Record<string, ReactNode> = {
  zoom: (
    <Screen>
      <g fill="var(--kit-line)">
        <rect height="8" rx="4" width="70" x="38" y="30" />
        <rect height="8" rx="4" width="110" x="38" y="46" />
        <rect height="8" rx="4" width="90" x="38" y="62" />
        <rect height="8" rx="4" width="60" x="38" y="78" />
      </g>
      <rect
        fill="none"
        height="58"
        rx="10"
        stroke="var(--c-red)"
        strokeWidth="5"
        width="86"
        x="116"
        y="54"
      />
      <path
        d="M150 72v26l7-6 5 11 5-2-5-11h9z"
        fill={INK}
        stroke="#fff"
        strokeLinejoin="round"
        strokeWidth="2.5"
      />
    </Screen>
  ),
  camera: (
    <Screen>
      <g fill="var(--kit-line)">
        <rect height="8" rx="4" width="120" x="80" y="30" />
        <rect height="8" rx="4" width="90" x="80" y="46" />
      </g>
      <circle cx="66" cy="92" fill="var(--c-pink)" r="30" />
      <g fill={INK}>
        <ellipse cx="57" cy="88" rx="3.2" ry="4.2" />
        <ellipse cx="75" cy="88" rx="3.2" ry="4.2" />
      </g>
      <path
        d="M59 98q7 6 14 0"
        fill="none"
        stroke={INK}
        strokeLinecap="round"
        strokeWidth="3"
      />
    </Screen>
  ),
  silence: (
    <svg aria-hidden="true" className="bh-kit-pic" viewBox="0 0 240 140">
      <g stroke="var(--c-green)" strokeLinecap="round" strokeWidth="7">
        <path d="M26 58v24M40 44v52M54 52v36M68 38v64M82 56v28" />
        <path d="M158 50v40M172 36v68M186 54v32M200 44v52M214 60v20" />
      </g>
      <rect
        fill="var(--kit-screen)"
        height="76"
        rx="12"
        width="52"
        x="94"
        y="32"
      />
      <g stroke="var(--kit-line)" strokeLinecap="round" strokeWidth="5">
        <path d="M108 70h4M118 70h4M128 70h4" />
      </g>
      <g fill="none" stroke={INK} strokeLinecap="round" strokeWidth="4">
        <circle cx="112" cy="122" fill="var(--c-yellow)" r="7" />
        <circle cx="130" cy="122" fill="var(--c-yellow)" r="7" />
        <path d="M115 116 135 96M127 116 107 96" />
      </g>
    </svg>
  ),
  captions: (
    <Screen>
      <circle cx="120" cy="52" fill="var(--kit-line)" r="20" />
      <rect fill={INK} height="30" rx="9" width="164" x="38" y="86" />
      <text
        fill="#fff"
        fontFamily="var(--font-bs-body), sans-serif"
        fontSize="13"
        fontWeight="600"
        x="52"
        y="106"
      >
        and that is the
      </text>
      <rect
        fill="var(--c-yellow)"
        height="20"
        rx="6"
        width="50"
        x="146"
        y="91"
      />
      <text
        fill={INK}
        fontFamily="var(--font-bs-body), sans-serif"
        fontSize="13"
        fontWeight="700"
        x="152"
        y="106"
      >
        trick
      </text>
    </Screen>
  ),
  cutout: (
    <svg aria-hidden="true" className="bh-kit-pic" viewBox="0 0 240 140">
      <defs>
        <pattern
          height="16"
          id="bh-kit-check"
          patternUnits="userSpaceOnUse"
          width="16"
        >
          <rect fill="var(--kit-screen)" height="16" width="16" />
          <rect fill="var(--kit-line)" height="8" width="8" />
          <rect fill="var(--kit-line)" height="8" width="8" x="8" y="8" />
        </pattern>
      </defs>
      <rect
        fill="url(#bh-kit-check)"
        height="120"
        rx="14"
        width="200"
        x="20"
        y="10"
      />
      <circle cx="120" cy="58" fill="var(--c-blue)" r="22" />
      <path d="M78 130c0-28 18-44 42-44s42 16 42 44z" fill="var(--c-blue)" />
      <g fill={INK}>
        <ellipse cx="112" cy="56" rx="2.8" ry="3.8" />
        <ellipse cx="128" cy="56" rx="2.8" ry="3.8" />
      </g>
    </svg>
  ),
  export: (
    <div aria-hidden="true" className="bh-kit-pic bh-kit-chips">
      {[
        ["MP4", "var(--c-red)"],
        ["GIF", "var(--c-orange)"],
        ["PNG", "var(--c-yellow)"],
        ["PDF", "var(--c-green)"],
        ["SVG", "var(--c-blue)"],
        ["3x", "var(--c-pink)"],
      ].map(([label, colour]) => (
        <span key={label} style={{ background: colour }}>
          {label}
        </span>
      ))}
    </div>
  ),
};

const TOOLS = [
  {
    pic: "zoom",
    title: "Zooms that follow you",
    body: "Every click is tracked, so the video zooms in where you worked.",
  },
  {
    pic: "camera",
    title: "Your face in the corner",
    body: "A camera bubble in any corner, recorded with your screen.",
  },
  {
    pic: "silence",
    title: "Silences cut for you",
    body: "Long pauses and ums come out in one go, on your own machine.",
  },
  {
    pic: "captions",
    title: "Captions, word by word",
    body: "Speech becomes timed text in 25 languages, without an upload.",
  },
  {
    pic: "cutout",
    title: "Cut-outs on your device",
    body: "Lift yourself off any frame for a thumbnail. No key needed.",
  },
  {
    pic: "export",
    title: "Export what you need",
    body: "Video, GIF and images, up to three times the size.",
  },
] as const;

/** A big plain sentence, the reel of app panels, then six tools in cards. */
export function Toolkit() {
  return (
    <section className="bh-section bh-kit">
      <div className="bh-wrap">
        <Reveal>
          <h2 className="bh-display bh-kit-say">
            A whole studio on your desktop.{" "}
            <em>
              Record with your camera, cut on a timeline, design the thumbnail
              on layers, and let an agent do the busywork while you watch.
            </em>
          </h2>
        </Reveal>
      </div>
      <Reel />
      <div className="bh-wrap">
        <ul className="bh-kit-grid">
          {TOOLS.map((tool, i) => (
            <li key={tool.title}>
              <Reveal className="bh-kit-card" delay={(i % 3) * 80}>
                <div className="bh-kit-art">{PICTURES[tool.pic]}</div>
                <h3>{tool.title}</h3>
                <p>{tool.body}</p>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
