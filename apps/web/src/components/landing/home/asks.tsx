import {
  Captions,
  Image,
  type LucideIcon,
  Scissors,
  ZoomIn,
} from "lucide-react";
import type { CSSProperties } from "react";
import "./asks.css";
import { Reveal } from "../site/reveal";

const ASKS: {
  colour: string;
  icon: LucideIcon;
  label: string;
  text: string;
  uses: string;
}[] = [
  {
    colour: "var(--c-orange)",
    icon: Scissors,
    label: "Tidy up",
    text: "Cut the long pauses and the ums, then export a vertical version.",
    uses: "Silence cuts, filler words, export",
  },
  {
    colour: "var(--c-blue)",
    icon: Image,
    label: "Thumbnails",
    text: "Make three thumbnails from the best frame, with my title on top.",
    uses: "Frames, cut-outs, templates",
  },
  {
    colour: "var(--c-pink)",
    icon: ZoomIn,
    label: "Polish",
    text: "Zoom in wherever I clicked, and put it on a yellow background.",
    uses: "Zooms, backgrounds",
  },
  {
    colour: "var(--c-green)",
    icon: Captions,
    label: "Captions",
    text: "Add captions to this take, then export it as an MP4.",
    uses: "Transcription, captions, export",
  },
];

/** What you can ask an agent for, on four bright cards. */
export function Asks() {
  return (
    <section className="bh-section bh-asks">
      <div className="bh-wrap">
        <Reveal className="bh-asks-head">
          <h2 className="bh-display bh-h2">
            Ask for it in plain words.{" "}
            <em>Your agent uses the same tools you do, on your own machine.</em>
          </h2>
        </Reveal>
      </div>
      <ul className="bh-asks-row">
        {ASKS.map((ask, i) => {
          const Icon = ask.icon;
          return (
            <li key={ask.label}>
              <Reveal className="bh-ask" delay={i * 70}>
                <div
                  className="bh-ask-card"
                  style={{ "--ask": ask.colour } as CSSProperties}
                >
                  <p className="bh-ask-label">
                    <Icon aria-hidden="true" size={20} strokeWidth={2.4} />
                    {ask.label}
                  </p>
                  <p className="bh-ask-text">{ask.text}</p>
                  <p className="bh-ask-uses">{ask.uses}</p>
                </div>
              </Reveal>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
