import { DownloadButton } from "@repo/ui/download-button";
import { ArrowDownToLine } from "lucide-react";
import "./download-hero.css";
import { type Placement, Scene } from "@/components/landing/site/cast";
import { click as playClick, download as playDownload } from "@/lib/sounds";
import {
  type DoorPlatform,
  megabytes,
  PlatformIcon,
  type PlatformId,
} from "./platforms";

const CAST: Placement[] = [
  { name: "frame", size: "clamp(84px, 9vw, 120px)", x: 16, y: 54, rot: -6 },
  { name: "clip", size: "clamp(78px, 8vw, 108px)", x: 40, y: 60, delay: 0.5 },
  {
    name: "rec",
    size: "clamp(90px, 10vw, 128px)",
    x: 64,
    y: 50,
    rot: 5,
    delay: 1,
  },
  { name: "bot", size: "clamp(74px, 7.6vw, 100px)", x: 87, y: 60, delay: 1.5 },
];

/** The main button: the first file for the visitor's own platform. */
function MainButton({
  githubUrl,
  platform,
}: {
  githubUrl: string;
  platform: DoorPlatform | undefined;
}) {
  const first = platform?.files[0];
  if (!(platform && first)) {
    return (
      <a
        className="bh-btn"
        data-look="ink"
        href={platform ? `${githubUrl}/releases` : "#files"}
        onClick={playClick}
      >
        <ArrowDownToLine aria-hidden="true" size={18} strokeWidth={2.2} />
        {platform ? "Open the releases page" : "Choose your download"}
      </a>
    );
  }
  return (
    <DownloadButton
      className="bh-btn dh-main"
      data-look="ink"
      href={first.url}
      icon={<PlatformIcon id={platform.id} />}
      note={
        first.size > 0 ? `${first.kind}, ${megabytes(first.size)}` : first.kind
      }
      noteClassName="dh-file"
      onClick={playDownload}
    >
      Download for {platform.label}
    </DownloadButton>
  );
}

/** The top of the download page: the cast, the title and one big button. */
export function DownloadHero({
  githubUrl,
  platforms,
  version,
  yours,
}: {
  githubUrl: string;
  platforms: DoorPlatform[];
  /** The release tag, or an empty string when GitHub could not be reached. */
  version: string;
  yours: PlatformId | null;
}) {
  return (
    <section className="dh">
      <div className="bh-wrap dh-inner">
        <Scene className="dh-cast" items={CAST} />
        <h1 className="bh-display dh-title">Download Backstage.</h1>
        <p className="bh-lead dh-lead">
          {version
            ? `Backstage ${version} is free and open source, for Mac, Windows and Linux. A license only removes the watermark on export.`
            : "We couldn't reach GitHub for the latest build just now. Every link below leads to the releases page instead."}
        </p>
        <MainButton
          githubUrl={githubUrl}
          platform={platforms.find((platform) => platform.id === yours)}
        />
      </div>
    </section>
  );
}
