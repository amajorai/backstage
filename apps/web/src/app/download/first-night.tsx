"use client";

import Link from "next/link";
import "./first-night.css";
import { DOCS_URL } from "@/components/landing/content";
import { priceAnchor } from "@/components/landing/price";
import { usePrice } from "@/components/landing/price-provider";
import { click as playClick } from "@/lib/sounds";

const steps = (anchor: string) =>
  [
    {
      title: "Open it",
      body: "Run the file you downloaded and open Backstage. The app is free to use.",
    },
    {
      title: "Make something",
      body: "Record a take, edit it, design the thumbnail, or hand the job to an agent.",
    },
    {
      title: "Take the watermark off",
      body: `Use it free on your own projects for as long as you like. A license is ${anchor}, once, and only removes the watermark on export.`,
    },
  ] as const;

/** What happens after the download, and the two ways on from here. */
export function FirstNight() {
  const { launch, price } = usePrice();
  return (
    <section className="bh-section sd-first">
      <div className="bh-wrap">
        <h2 className="bh-display bh-h2">
          Then three steps. <em>From download to your first video.</em>
        </h2>
        <ol className="sd-steps">
          {steps(priceAnchor(launch)).map((step, index) => (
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
            data-look="ink"
            href="/#pricing"
            onClick={playClick}
          >
            Buy for ${price}
          </Link>
          <a
            className="bh-btn"
            href={`${DOCS_URL}/docs/get-started/install`}
            onClick={playClick}
          >
            Read the install guide
          </a>
          <Link className="bh-btn" href="/" onClick={playClick}>
            See what it does
          </Link>
        </div>
      </div>
    </section>
  );
}
