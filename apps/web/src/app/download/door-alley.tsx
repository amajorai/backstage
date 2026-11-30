import "./alley.css";
import "./doors.css";
import { CurtainMark } from "@/components/landing/site/icons";
import { click as playClick, download as playDownload } from "@/lib/sounds";
import {
  type DoorPlatform,
  megabytes,
  PlatformIcon,
  type PlatformId,
} from "./platforms";

/** One door in the alley wall. It swings in when hovered, focused or lit. */
function Door({
  githubUrl,
  platform,
  yours,
}: {
  githubUrl: string;
  platform: DoorPlatform;
  yours: boolean;
}) {
  const first = platform.files[0];
  // Without a build for this platform the door leads to the releases page.
  const link = first
    ? {
        "aria-label": `Download Backstage for ${platform.label}: ${first.kind}, ${megabytes(first.size)}`,
        href: first.url,
        onClick: playDownload,
      }
    : {
        "aria-label": `Backstage for ${platform.label} is not in this release. Open the releases page.`,
        href: `${githubUrl}/releases`,
        onClick: playClick,
        rel: "noopener",
        target: "_blank",
      };

  return (
    <div
      className="sd-door"
      data-locked={first ? undefined : ""}
      data-platform={platform.id}
      data-yours={yours ? "" : undefined}
    >
      <span className="bh-sign sd-tag">{yours ? "Your door" : ""}</span>
      <span aria-hidden="true" className="sd-lamp" />
      <div className="sd-opening">
        <span aria-hidden="true" className="sd-inside">
          <CurtainMark size={64} />
        </span>
        <a className="sd-leaf" {...link}>
          <span className="sd-pane">
            <PlatformIcon id={platform.id} />
          </span>
          <span className="bh-sign sd-plaque">{platform.label}</span>
          <span className="sd-panel" />
          <span className="sd-knob" />
          <span className="sd-kick" />
        </a>
      </div>
      <span aria-hidden="true" className="sd-step" />
    </div>
  );
}

/** The brick alley behind the theatre, with one lit door per platform. */
export function DoorAlley({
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
    <section className="sd-alley bh-dark">
      <div aria-hidden="true" className="sd-wall" />
      <div className="sd-head">
        <span className="bh-eyebrow">Stage door</span>
        <h1 className="bh-display">
          Come in through the <em>stage door.</em>
        </h1>
        <p className="bh-lead">
          {version
            ? `Backstage ${version} is free to download and open source. Pick the door for your machine.`
            : "We couldn't reach GitHub for the latest build just now. Every door leads to the releases page instead."}
        </p>
      </div>
      <div className="sd-doors">
        {platforms.map((platform) => (
          <Door
            githubUrl={githubUrl}
            key={platform.id}
            platform={platform}
            yours={yours === platform.id}
          />
        ))}
      </div>
      <div aria-hidden="true" className="sd-ground" />
    </section>
  );
}
