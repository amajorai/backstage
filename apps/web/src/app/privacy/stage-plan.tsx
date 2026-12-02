import type { CSSProperties } from "react";
import "./privacy.css";

/** What stays on stage: the props on the plan in the head. */
const ON_STAGE = [
  "Recordings",
  "Video edits",
  "Images and thumbnails",
  "Transcripts",
  "Captions",
  "Silence and filler cuts",
  "Your AI keys, locked",
] as const;

/** What goes out of the stage door, each tag in one light of the rig. */
const OUT_THE_DOOR = [
  {
    gel: "oklch(0.878 0.138 202.9)",
    title: "Model downloads",
    when: "Files only. Nothing of yours goes up.",
    href: "#downloads",
  },
  {
    gel: "oklch(0.831 0.139 72)",
    title: "Filler word license check",
    when: "About once a month. No audio, no text.",
    href: "#license-check",
  },
  {
    gel: "oklch(0.699 0.226 351.9)",
    title: "Your AI provider",
    when: "Only when you use an AI feature.",
    href: "#ai",
  },
  {
    gel: "oklch(0.896 0.184 152.9)",
    title: "Usage analytics and logs",
    when: "You can switch both off.",
    href: "#analytics",
  },
  {
    gel: "oklch(0.649 0.189 276)",
    title: "License key, with Polar",
    when: "When you activate, and when the app starts.",
    href: "#account",
  },
] as const;

/**
 * The plan of the house: your machine is the stage, with its props on the
 * boards, and a short row of tags by the stage door for what goes out.
 */
export function StagePlan() {
  return (
    <figure className="pv-plan">
      <div className="pv-stage">
        <figcaption className="bh-sign pv-plan-label">
          On stage: your machine
        </figcaption>
        <ul className="pv-props">
          {ON_STAGE.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <div className="pv-door">
        <span className="bh-sign pv-plan-label">Out the stage door</span>
        <ol className="pv-tags">
          {OUT_THE_DOOR.map((tag, index) => (
            <li
              key={tag.title}
              style={{ "--gel": tag.gel, "--i": index } as CSSProperties}
            >
              <a href={tag.href}>
                <strong>{tag.title}</strong>
                <span>{tag.when}</span>
              </a>
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
}
