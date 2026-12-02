import type { ReactNode } from "react";
import "./feature.css";
import { Reveal } from "../site/reveal";
import { BACKDROPS } from "./backdrops";

/** A product section: words on one side, a working demo on the other. */
export function Feature({
  backdrop,
  demo,
  eyebrow,
  flip,
  hint,
  id,
  lead,
  points,
  title,
  wide,
}: {
  /** Stand the demo on one of the editor's backgrounds, by its name. */
  backdrop?: (typeof BACKDROPS)[number][0];
  demo: ReactNode;
  eyebrow: string;
  /** Put the demo on the left. */
  flip?: boolean;
  /** One line under the demo saying what to try. */
  hint?: string;
  id: string;
  lead: string;
  points: string[];
  title: ReactNode;
  /** Stack the words above a full-width demo. */
  wide?: boolean;
}) {
  const background = BACKDROPS.find(([name]) => name === backdrop)?.[1];

  return (
    <section className="bh-section" id={id}>
      <div
        className="bh-wrap bh-feature"
        data-flip={flip ? "" : undefined}
        data-wide={wide ? "" : undefined}
      >
        <Reveal className="bh-feature-copy">
          <span className="bh-eyebrow">{eyebrow}</span>
          <h2 className="bh-display bh-h2">{title}</h2>
          <div className="bh-feature-text">
            <p className="bh-lead">{lead}</p>
            <ul className="bh-points">
              {points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
        </Reveal>
        <Reveal delay={100}>
          {background ? (
            <div className="bh-feature-set" style={{ background }}>
              {demo}
            </div>
          ) : (
            demo
          )}
          {hint ? <p className="bh-try">{hint}</p> : null}
        </Reveal>
      </div>
    </section>
  );
}
