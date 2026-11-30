// The hero picture: the Backstage video editor, drawn in HTML so it stays
// sharp and moves. A 12 second loop plays the recording; each brass block on
// the zoom track zooms the picture to where the cursor clicked.

import { ArrowLeft, Download, Play, Scissors, ZoomIn } from "lucide-react";
import type { ReactNode } from "react";
import "./editor.css";
import {
  AppWindow,
  Meter,
  Panel,
  PanelSection,
  Segmented,
  Swatches,
  Take,
} from "./app-window";
import { BACKDROPS } from "./backdrops";
import { RecordingScreen } from "./recording";

const RULER = Array.from(
  { length: 13 },
  (_, i) => `0:${String(i).padStart(2, "0")}`
);
/** Where each zoom sits on its track, in percent of the clip. */
const ZOOMS = [
  { left: 10, width: 22 },
  { left: 44, width: 18 },
  { left: 74, width: 18 },
];
const BACKGROUND_KINDS = ["None", "Color", "Gradient", "Image"].map(
  (label) => ({ id: label, label })
);

function Inspector() {
  return (
    <Panel>
      <PanelSection title="Zoom">
        <div className="bh-app-row">
          <span>Zoom effects</span>
          <span className="bh-ed-toggle" />
        </div>
        <Meter label="Follow cursor" value={60} />
        <span className="bh-app-ghost">Generate from clicks</span>
        <p className="bh-app-dim">3 zooms from your clicks.</p>
      </PanelSection>
      <PanelSection title="Background">
        <Segmented fit options={BACKGROUND_KINDS} value="Gradient" />
        <Swatches selected={0} />
      </PanelSection>
      <PanelSection title="Frame">
        <Meter label="Padding" value={42} />
        <Meter label="Corners" value={30} />
      </PanelSection>
    </Panel>
  );
}

function Track({
  children,
  className,
  name,
}: {
  children?: ReactNode;
  className?: string;
  name: string;
}) {
  return (
    <div className="bh-tl-row">
      <span className="bh-tl-name">{name}</span>
      <div className={className ? `bh-tl-track ${className}` : "bh-tl-track"}>
        {children}
      </div>
    </div>
  );
}

function Timeline() {
  return (
    <div className="bh-ed-timeline">
      <div className="bh-tl-ruler">
        {RULER.map((time) => (
          <span key={time}>{time}</span>
        ))}
      </div>
      <Track name="Clips">
        <div className="bh-tl-clip">
          <b>Clip 1</b> 0:12.00
        </div>
      </Track>
      <Track name="Zoom">
        {ZOOMS.map((zoom) => (
          <span
            className="bh-tl-zoom"
            key={zoom.left}
            style={{ left: `${zoom.left}%`, width: `${zoom.width}%` }}
          >
            2.0x
          </span>
        ))}
      </Track>
      <Track className="bh-tl-wave" name="Audio" />
      <div className="bh-tl-headlane">
        <span className="bh-tl-head" />
      </div>
    </div>
  );
}

export function EditorWindow() {
  return (
    <AppWindow
      bar={
        <>
          <ArrowLeft aria-hidden="true" size={15} />
          <b>Launch demo</b>
          <span className="bh-app-dim">Saved</span>
          <span className="bh-app-spacer" />
          <span className="bh-app-export">
            <Download aria-hidden="true" size={13} />
            Export
          </span>
        </>
      }
      className="bh-ed"
      label="The Backstage video editor. A screen recording sits on a red background while the timeline adds zooms where the cursor clicked."
    >
      <div className="bh-ed-main">
        <Take background={BACKDROPS[0][1]} corners="10px" padding="6.5%">
          <div className="bh-ed-zoom">
            <RecordingScreen />
            <span className="bh-ed-click" />
            <span className="bh-ed-cursor" />
          </div>
        </Take>
        <Inspector />
      </div>

      <div className="bh-ed-transport">
        <Play aria-hidden="true" fill="currentColor" size={13} />
        <span className="bh-app-dim">0:12.00</span>
        <span className="bh-app-spacer" />
        <span className="bh-ed-tool">
          <Scissors aria-hidden="true" size={13} /> Split
        </span>
        <span className="bh-ed-tool">
          <ZoomIn aria-hidden="true" size={13} /> Zoom
        </span>
      </div>
      <Timeline />
    </AppWindow>
  );
}
