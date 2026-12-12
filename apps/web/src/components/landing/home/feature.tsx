import { ArrowRight } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import "./feature.css";
import { type CastName, Character } from "../site/cast";
import { Reveal } from "../site/reveal";

/**
 * A product section, numbered like a chapter: the words on one side and a
 * working demo on a tinted set on the other, with its cast member on top.
 */
export function Feature({
  cast,
  demo,
  eyebrow,
  extra,
  flip,
  guide,
  hint,
  id,
  lead,
  number,
  points,
  tint,
  title,
  wide,
}: {
  /** The character who sits on the demo's set. */
  cast: CastName;
  demo: ReactNode;
  eyebrow: string;
  /** Something more under the points, such as a row of logos. */
  extra?: ReactNode;
  /** Put the demo on the left. */
  flip?: boolean;
  /** The chapter's how-to page in the docs. */
  guide?: { href: string; label: string };
  /** One line under the demo saying what to try. */
  hint?: string;
  id: string;
  lead: string;
  /** The chapter number, such as "01". */
  number: string;
  points: string[];
  /** The colour of the set, as a CSS colour. */
  tint: string;
  title: ReactNode;
  /** Stack the words above a full-width demo. */
  wide?: boolean;
}) {
  return (
    <section className="bh-section" id={id}>
      <div
        className="bh-wrap bh-feature"
        data-flip={flip ? "" : undefined}
        data-wide={wide ? "" : undefined}
        style={{ "--tint": tint } as CSSProperties}
      >
        <Reveal className="bh-feature-copy">
          <p className="bh-feature-tag">
            <span className="bh-feature-no">{number}</span>
            {eyebrow}
          </p>
          <h2 className="bh-display bh-h2">{title}</h2>
          <p className="bh-lead">{lead}</p>
          <ul className="bh-points">
            {points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
          {extra}
          {guide ? (
            <a
              className="bh-btn bh-feature-guide"
              data-size="sm"
              href={guide.href}
            >
              {guide.label}
              <ArrowRight aria-hidden="true" size={15} strokeWidth={2.2} />
            </a>
          ) : null}
        </Reveal>
        <Reveal className="bh-feature-demo" delay={100}>
          <div className="bh-feature-set">
            <Character className="bh-feature-cast" name={cast} />
            {demo}
          </div>
          {hint ? <p className="bh-try">{hint}</p> : null}
        </Reveal>
      </div>
    </section>
  );
}
