"use client";

import { ArrowDownToLine } from "lucide-react";
import "./pricing.css";
import { LAUNCH_ENDS_LABEL } from "../price";
import { usePrice } from "../price-provider";
import { Character } from "../site/cast";
import { Reveal } from "../site/reveal";
import { BuyButton } from "./cta";

const INCLUDED = [
  "No watermark on your exports",
  "Recorder, video editor, image editor and agent tools",
  "Mac, Windows and Linux",
  "One year of updates, then keep what you have",
  "Every device you personally use",
  "Email support from the people who made it",
  "30-day refunds, no questions",
];

/** The one price on a soft card, with the ways in on a yellow panel. */
export function Pricing({ onDownload }: { onDownload: () => void }) {
  const { launch, list, price } = usePrice();
  return (
    <section className="bh-section" id="pricing">
      <div className="bh-wrap">
        <Reveal className="bh-pricing-head">
          <h2 className="bh-display bh-h2">
            One price. <em>Every tool, every computer.</em>
          </h2>
        </Reveal>
        <Reveal delay={100}>
          <div className="bh-price">
            <div className="bh-price-main">
              <p className="bh-price-name">Backstage Lifetime</p>
              <p className="bh-price-tag">
                <span className="bh-display">${price}</span>
                {launch ? (
                  <span className="bh-price-was">
                    <span className="sr-only">Was </span>
                    <s>${list}</s>
                    <span>once, launch price until {LAUNCH_ENDS_LABEL}</span>
                  </span>
                ) : (
                  <span className="bh-price-was">
                    <span>once</span>
                  </span>
                )}
              </p>
              <ul className="bh-price-list">
                {INCLUDED.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="bh-price-side">
              <Character className="bh-price-cast" name="frame" />
              <BuyButton main />
              <button
                className="bh-btn bh-price-try"
                onClick={onDownload}
                type="button"
              >
                <ArrowDownToLine
                  aria-hidden="true"
                  size={18}
                  strokeWidth={2.2}
                />
                Try it free first
              </button>
              <small>
                The free version has every feature and unlimited exports, with a
                small watermark. Paid in USD through Polar. No renewal and no
                card kept on file.
              </small>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
