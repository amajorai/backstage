"use client";

import "./last-call.css";
import { priceAnchor } from "../price";
import { usePrice } from "../price-provider";
import { type Placement, Scene } from "../site/cast";
import { CtaRow } from "./cta";

// The whole cast, standing on the edge of the footer.
const LINE_UP: Placement[] = [
  { name: "wave", size: "52px", x: 4, y: 40, delay: 0.3 },
  { name: "frame", size: "clamp(84px, 9vw, 124px)", x: 17, y: 56, rot: -5 },
  { name: "dot", size: "26px", x: 28, y: 20, delay: 1.2 },
  { name: "clip", size: "clamp(80px, 8.4vw, 116px)", x: 38, y: 58, delay: 0.6 },
  {
    name: "rec",
    size: "clamp(92px, 10vw, 136px)",
    x: 60,
    y: 52,
    rot: 4,
    delay: 1,
  },
  { name: "play", size: "40px", x: 72, y: 16, rot: 10, delay: 1.8 },
  { name: "bot", size: "clamp(78px, 8vw, 110px)", x: 82, y: 58, delay: 1.4 },
  { name: "ring", size: "40px", x: 96, y: 40, delay: 0.9 },
];

/** The last word, then the cast waiting by the door. */
export function LastCall({ onDownload }: { onDownload: () => void }) {
  const { launch } = usePrice();
  return (
    <section className="bh-last">
      <div className="bh-wrap bh-last-inner">
        <h2 className="bh-display bh-last-title">
          Make the next one <em>backstage.</em>
        </h2>
        <p className="bh-lead">
          Free to use. Taking the watermark off is {priceAnchor(launch)}. Mac,
          Windows and Linux.
        </p>
        <CtaRow onDownload={onDownload} />
      </div>
      <Scene className="bh-wrap bh-last-cast" items={LINE_UP} />
    </section>
  );
}
