import Link from "next/link";
import "./first-night.css";
import { PRICE } from "@/components/landing/content";
import { click as playClick } from "@/lib/sounds";

const STEPS = [
  {
    title: "Walk in",
    body: "Run the file you downloaded and open Backstage. The app is free to use.",
  },
  {
    title: "Make something",
    body: "Record a take, edit it, design the thumbnail, or hand the job to an agent.",
  },
  {
    title: "Keep it for good",
    body: `Look around for as long as you like. A ticket is $${PRICE} once, and it is yours to keep.`,
  },
] as const;

/** What happens after the download, and the two ways on from here. */
export function FirstNight() {
  return (
    <section className="bh-section sd-first">
      <div className="bh-wrap">
        <span className="bh-eyebrow">First night</span>
        <h2 className="bh-display bh-h2">
          Three steps to <em>your first show.</em>
        </h2>
        <ol className="sd-steps">
          {STEPS.map((step, index) => (
            <li key={step.title}>
              <span aria-hidden="true" className="bh-display sd-step-no">
                {index + 1}
              </span>
              <h3 className="bh-display">{step.title}</h3>
              <p>{step.body}</p>
            </li>
          ))}
        </ol>
        <div className="bh-cta-row">
          <Link
            className="bh-btn"
            data-look="velvet"
            href="/#pricing"
            onClick={playClick}
          >
            Get your ticket for ${PRICE}
          </Link>
          <Link
            className="bh-btn"
            data-look="line"
            href="/"
            onClick={playClick}
          >
            See what it does
          </Link>
        </div>
      </div>
    </section>
  );
}
