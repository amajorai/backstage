"use client";

import { Check, Eye, Loader2, Pause, Play, Square } from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";
import "./reel.css";
import { BACKDROPS } from "./backdrops";

// Each tile is a bright colour with one small panel from the app on it.
// They are pictures, so screen readers get the row's label instead.

function Panel({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <div className="rl-panel">
      {title ? <p className="rl-title">{title}</p> : null}
      {children}
    </div>
  );
}

const TILES: { colour: string; panel: ReactNode }[] = [
  {
    colour: "var(--c-red)",
    panel: (
      <div className="rl-bar">
        <span className="rl-rec" />
        <strong>00:12</strong>
        <span className="rl-bar-btn">
          <Pause size={14} strokeWidth={2.6} />
        </span>
        <span className="rl-bar-btn" data-stop="">
          <Square fill="currentColor" size={11} />
        </span>
      </div>
    ),
  },
  {
    colour: "var(--c-yellow)",
    panel: (
      <Panel title="Export">
        <div className="rl-seg">
          <span data-on="">MP4</span>
          <span>GIF</span>
          <span>WebM</span>
        </div>
        <div className="rl-row">
          <span>Resolution</span>
          <strong>1080p</strong>
        </div>
        <span className="rl-gold">Export video</span>
      </Panel>
    ),
  },
  {
    colour: "var(--c-blue)",
    panel: (
      <Panel title="Zoom">
        <div className="rl-row">
          <span>Zoom effects</span>
          <span className="rl-toggle" />
        </div>
        <div className="rl-row">
          <span>Follow cursor</span>
          <strong>60%</strong>
        </div>
        <span className="rl-slider" style={{ "--v": "60%" } as CSSProperties} />
      </Panel>
    ),
  },
  {
    colour: "var(--c-green)",
    panel: (
      <Panel title="Captions">
        <p className="rl-words">
          so this is how the <mark>zoom</mark> follows my cursor around the page
        </p>
      </Panel>
    ),
  },
  {
    colour: "var(--c-pink)",
    panel: (
      <Panel title="Background">
        <div className="rl-swatches">
          {BACKDROPS.map(([name, background], i) => (
            <span
              data-on={i === 1 ? "" : undefined}
              key={name}
              style={{ background }}
            />
          ))}
        </div>
      </Panel>
    ),
  },
  {
    colour: "var(--c-orange)",
    panel: (
      <Panel title="Layers">
        {["Title", "Cut-out", "Shapes", "Background"].map((layer, i) => (
          <div
            className="rl-layer"
            data-on={i === 1 ? "" : undefined}
            key={layer}
          >
            <span className="rl-layer-pic" />
            {layer}
            <Eye size={14} />
          </div>
        ))}
      </Panel>
    ),
  },
  {
    colour: "var(--c-violet)",
    panel: (
      <Panel title="Agent">
        <div className="rl-step">
          <Check size={14} strokeWidth={3} />
          Found the long pauses
        </div>
        <div className="rl-step">
          <Check size={14} strokeWidth={3} />
          Cut them from the take
        </div>
        <div className="rl-step" data-busy="">
          <Loader2 size={14} strokeWidth={3} />
          Exporting the video
        </div>
      </Panel>
    ),
  },
  {
    colour: "var(--c-teal)",
    panel: (
      <div className="rl-thumb">
        <span className="rl-thumb-title">My desk setup</span>
        <span className="rl-thumb-me" />
      </div>
    ),
  },
];

function Row({ reverse, tiles }: { reverse?: boolean; tiles: typeof TILES }) {
  // Two copies, so the strip loops without a seam.
  return (
    <div className="rl-row-track" data-reverse={reverse ? "" : undefined}>
      {[0, 1].map((copy) =>
        tiles.map((tile) => (
          <div
            aria-hidden={copy ? "true" : undefined}
            className="rl-tile"
            key={`${copy}-${tile.colour}`}
            style={{ background: tile.colour }}
          >
            {tile.panel}
          </div>
        ))
      )}
    </div>
  );
}

/** A slow strip of bright tiles, each showing one panel of the app, with a
 * button that stops it. */
export function Reel() {
  const [paused, setPaused] = useState(false);
  return (
    <div className="rl-wrap">
      <div
        aria-label="Panels from the app: recording, export, zoom, captions, backgrounds, layers, agents and thumbnails"
        className="rl"
        data-paused={paused ? "" : undefined}
        role="img"
      >
        <Row tiles={TILES} />
        <Row reverse tiles={[...TILES.slice(4), ...TILES.slice(0, 4)]} />
      </div>
      <button
        aria-pressed={paused}
        className="rl-pause"
        onClick={() => setPaused((p) => !p)}
        type="button"
      >
        {paused ? (
          <Play aria-hidden="true" size={14} />
        ) : (
          <Pause aria-hidden="true" size={14} />
        )}
        {paused ? "Play" : "Pause"}
      </button>
    </div>
  );
}
