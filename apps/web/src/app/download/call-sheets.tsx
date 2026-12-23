import type { ReactNode } from "react";
import "./call-sheets.css";
import { click as playClick, download as playDownload } from "@/lib/sounds";
import {
  type DoorPlatform,
  megabytes,
  PlatformIcon,
  type PlatformId,
} from "./platforms";

function DownloadGlyph() {
  return (
    <svg
      aria-hidden="true"
      className="sd-file-glyph"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
    </svg>
  );
}

function Sheet({
  platform,
  yours,
}: {
  platform: DoorPlatform;
  yours: boolean;
}) {
  return (
    <div
      className="sd-sheet"
      data-platform={platform.id}
      data-yours={yours ? "" : undefined}
    >
      <div className="sd-sheet-top">
        <span className="sd-sheet-icon">
          <PlatformIcon id={platform.id} />
        </span>
        <div>
          <h3 className="bh-display">
            {platform.label}
            {yours && <span className="sr-only"> (your computer)</span>}
          </h3>
          <p>{platform.requirement}</p>
        </div>
      </div>
      {platform.files.length > 0 ? (
        <ul className="sd-files">
          {platform.files.map((file) => (
            <li key={file.url}>
              <a href={file.url} onClick={playDownload}>
                <span>{file.kind}</span>
                <span className="sd-file-size">{megabytes(file.size)}</span>
                <DownloadGlyph />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sd-sheet-none">Not in this release.</p>
      )}
    </div>
  );
}

/** Every file in the release, on one coloured card per platform. */
export function CallSheets({
  githubUrl,
  platforms,
  summary,
  yours,
}: {
  githubUrl: string;
  platforms: DoorPlatform[];
  /** The line beside the heading: which release this is. */
  summary: ReactNode;
  yours: PlatformId | null;
}) {
  return (
    <section className="bh-section sd-sheets" id="files">
      <div className="bh-wrap">
        <div className="sd-sheets-head">
          <h2 className="bh-display bh-h3">Every download</h2>
          <p>{summary}</p>
        </div>
        <div className="sd-sheet-grid">
          {platforms.map((platform) => (
            <Sheet
              key={platform.id}
              platform={platform}
              yours={yours === platform.id}
            />
          ))}
        </div>
        <p className="sd-note">
          Signatures, checksums and every earlier build are on{" "}
          <a
            href={`${githubUrl}/releases`}
            onClick={playClick}
            rel="noopener"
            target="_blank"
          >
            GitHub releases
          </a>
          .
        </p>
      </div>
    </section>
  );
}
