"use client";

import type { ReactNode } from "react";
import { ACTS, Reveal } from "../kit";

// ─── Act frame ────────────────────────────────────────────────────────
export function Act({
  index,
  flip,
  direction,
  lead,
  points,
  tryLine,
  extra,
  onStage = true,
  children,
}: {
  index: number;
  flip?: boolean;
  direction: string;
  lead: string;
  points: string[];
  tryLine: string;
  extra?: ReactNode;
  onStage?: boolean;
  children: ReactNode;
}) {
  const act = ACTS[index];
  return (
    <section
      className={`bs-act ${act.cls}`}
      data-flip={flip ? "" : undefined}
      id={act.id}
    >
      <div className="bs-wrap bs-act-grid">
        <Reveal className="bs-act-copy">
          <header className="bs-act-head">
            <span aria-hidden="true" className="bs-numeral">
              {act.no}
            </span>
            <span className="bs-label bs-act-no">
              Act {act.no} · {act.role}
            </span>
            <h2 className="bs-display bs-act-title">{act.name}</h2>
          </header>
          <p className="bs-direction">{direction}</p>
          <p className="bs-lead">{lead}</p>
          {extra}
          <ul className="bs-points">
            {points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
          <span className="bs-label bs-try">{tryLine}</span>
        </Reveal>
        <Reveal className={onStage ? "bs-on-stage" : undefined} delay={140}>
          {children}
        </Reveal>
      </div>
    </section>
  );
}
