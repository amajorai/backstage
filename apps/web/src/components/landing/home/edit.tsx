"use client";

import { ZoomIn, ZoomOut } from "lucide-react";
import { useState } from "react";
import "./edit.css";
import { click as playClick } from "@/lib/sounds";
import { DOCS_URL } from "../content";
import { SwapIcon, SwapText } from "../site/motion";
import {
  AppWindow,
  Meter,
  Panel,
  PanelSection,
  Swatches,
  Take,
} from "./app-window";
import { BACKDROPS } from "./backdrops";
import { Feature } from "./feature";
import { RecordingScreen } from "./recording";

const MAX_PADDING = 16;
const MAX_CORNERS = 28;

/** The editor's look controls, live: background, padding, corners, zoom. */
function LookDemo() {
  const [backdrop, setBackdrop] = useState(0);
  const [padding, setPadding] = useState(9);
  const [corners, setCorners] = useState(14);
  const [zoomed, setZoomed] = useState(false);

  return (
    <AppWindow className="bh-dr">
      <Take
        background={BACKDROPS[backdrop][1]}
        corners={`${corners}px`}
        padding={`${padding}%`}
      >
        <div className="bh-dr-zoom" data-zoomed={zoomed ? "" : undefined}>
          <RecordingScreen />
        </div>
      </Take>
      <Panel>
        <PanelSection title="Background">
          <Swatches onSelect={setBackdrop} selected={backdrop} />
          <span className="bh-app-dim">{BACKDROPS[backdrop][0]}</span>
        </PanelSection>
        <PanelSection title="Frame">
          <Meter
            label="Padding"
            max={MAX_PADDING}
            onChange={setPadding}
            value={padding}
          />
          <Meter
            label="Corners"
            max={MAX_CORNERS}
            onChange={setCorners}
            value={corners}
          />
        </PanelSection>
        <PanelSection title="Zoom">
          <button
            className="bh-app-ghost"
            onClick={() => {
              playClick();
              setZoomed(!zoomed);
            }}
            type="button"
          >
            <SwapIcon
              a={<ZoomIn size={14} />}
              b={<ZoomOut size={14} />}
              on={zoomed}
            />
            <SwapText>{zoomed ? "Zoom out" : "Zoom to the click"}</SwapText>
          </button>
        </PanelSection>
      </Panel>
    </AppWindow>
  );
}

export function EditSection() {
  return (
    <Feature
      cast="clip"
      demo={<LookDemo />}
      eyebrow="Edit"
      guide={{
        href: `${DOCS_URL}/docs/edit/video-editor`,
        label: "Read the editing guide",
      }}
      hint="Change the background, padding and corners."
      id="edit"
      lead="Put the take on a background, round the corners and let the camera follow your clicks. Then cut what you don't need and export on your own machine."
      number="02"
      points={[
        "Automatic zooms from your clicks, editable on their own track",
        "Backgrounds, padding, rounded corners and shadow",
        "Split, trim and change speed on the timeline",
      ]}
      tint="var(--c-yellow)"
      title="Make it look produced."
      wide
    />
  );
}
