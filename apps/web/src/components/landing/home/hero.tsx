import "./hero.css";
import { PlatformIcon } from "@/app/download/platforms";
import { Character, type Placement, Scene } from "../site/cast";
import { CtaRow } from "./cta";
import { LiveDemo } from "./live-demo";

// Two dense clusters, each on soft floors: a lead character, a friend and
// the props of the job (tokens, a lens for zooms, a reel, a mic).
const LEFT: Placement[] = [
  { name: "disk", size: "62%", x: 50, y: 50 },
  { name: "disk", size: "30%", x: 18, y: 80 },
  { name: "disk", size: "22%", x: 84, y: 20 },
  { name: "frame", size: "clamp(150px, 14vw, 210px)", x: 46, y: 48, rot: -6 },
  {
    name: "token",
    size: "clamp(52px, 4.6vw, 66px)",
    x: 18,
    y: 79,
    rot: -12,
    delay: 0.6,
  },
  { name: "star", size: "44px", x: 82, y: 14, rot: 12, delay: 1.2 },
  { name: "star", size: "26px", x: 40, y: 6, rot: -8, delay: 2.1 },
  {
    name: "heart",
    size: "clamp(48px, 4.2vw, 60px)",
    x: 90,
    y: 42,
    rot: 10,
    delay: 0.3,
  },
  {
    name: "lens",
    size: "clamp(54px, 4.8vw, 70px)",
    x: 84,
    y: 74,
    rot: -8,
    delay: 1.6,
  },
  { name: "wave", size: "54px", x: 16, y: 18, delay: 0.9 },
  { name: "cursor", size: "40px", x: 50, y: 92, rot: -10, delay: 1.9 },
  { name: "dot", size: "24px", x: 6, y: 30, delay: 1.4 },
  { name: "ring", size: "34px", x: 6, y: 52, delay: 0.4 },
];

const RIGHT: Placement[] = [
  { name: "disk", size: "58%", x: 52, y: 40 },
  { name: "disk", size: "32%", x: 80, y: 80 },
  { name: "disk", size: "20%", x: 14, y: 22 },
  { name: "rec", size: "clamp(140px, 12.5vw, 186px)", x: 58, y: 34, rot: 5 },
  { name: "bot", size: "clamp(108px, 9.4vw, 140px)", x: 28, y: 74, delay: 0.7 },
  {
    name: "bubble",
    size: "clamp(58px, 5vw, 74px)",
    x: 86,
    y: 8,
    rot: 6,
    delay: 1.1,
  },
  {
    name: "reel",
    size: "clamp(50px, 4.4vw, 62px)",
    x: 14,
    y: 22,
    rot: -14,
    delay: 0.2,
  },
  { name: "check", size: "48px", x: 74, y: 74, delay: 1.7 },
  { name: "mic", size: "48px", x: 88, y: 86, rot: 12, delay: 0.5 },
  { name: "star", size: "34px", x: 36, y: 8, rot: 14, delay: 2.2 },
  { name: "scissors", size: "40px", x: 6, y: 52, rot: -14, delay: 1.3 },
  { name: "dot", size: "20px", x: 92, y: 44, delay: 0.3 },
];

// On narrow screens the cast stands in one row above the headline.
const ROW: Placement[] = [
  { name: "frame", size: "84px", x: 14, y: 52, rot: -6 },
  { name: "clip", size: "76px", x: 38, y: 58, delay: 0.5 },
  { name: "rec", size: "88px", x: 63, y: 48, rot: 4, delay: 1 },
  { name: "bot", size: "72px", x: 87, y: 58, delay: 1.5 },
];

const TABS = [
  ["#record", "For recording", "var(--c-red)"],
  ["#edit", "For editing", "var(--c-yellow)"],
  ["#design", "For thumbnails", "var(--c-blue)"],
  ["#agents", "For agents", "var(--c-green)"],
] as const;

// The three systems Backstage runs on, as logos beside the words.
const OS = ["macos", "windows", "linux"] as const;

export function Hero({ onDownload }: { onDownload: () => void }) {
  return (
    <section className="bh-hero">
      <Scene className="bh-hero-cast" items={LEFT} />
      <Scene className="bh-hero-cast" items={RIGHT} />
      <div className="bh-wrap bh-hero-copy">
        <Scene className="bh-hero-row" items={ROW} />
        <p className="bh-hero-pill">
          The open-source Canva alternative, with video built in
        </p>
        <h1 className="bh-display bh-hero-title">
          Agentic video and <em>image editing</em>
        </h1>
        <p className="bh-lead bh-hero-lead">
          Record your screen and take screenshots, then edit the video and
          design the image. Do it yourself or hand it to an AI agent, and it all
          stays on your own computer.
        </p>
        <CtaRow onDownload={onDownload} />
        <p className="bh-hero-meta">
          <span aria-hidden="true" className="bh-hero-os">
            {OS.map((id) => (
              <PlatformIcon id={id} key={id} size={16} />
            ))}
          </span>
          Free on Mac, Windows and Linux. Open source, and it runs on your own
          computer.
        </p>
      </div>
      <div className="bh-wrap bh-hero-stage">
        <Character className="bh-hero-peek" name="clip" />
        <div className="bh-hero-set">
          <span aria-hidden="true" className="bh-hero-blob" data-n="1" />
          <span aria-hidden="true" className="bh-hero-blob" data-n="2" />
          <span aria-hidden="true" className="bh-hero-blob" data-n="3" />
          <LiveDemo onDownload={onDownload} />
        </div>
        <nav aria-label="What it is for" className="bh-hero-tabs">
          {TABS.map(([href, label, colour]) => (
            <a className="bh-glass" href={href} key={href}>
              <span style={{ background: colour }} />
              {label}
            </a>
          ))}
        </nav>
      </div>
    </section>
  );
}
