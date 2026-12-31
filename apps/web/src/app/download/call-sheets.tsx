import { DownloadButton } from "@repo/ui/download-button";
import type { ReactNode } from "react";
import "./call-sheets.css";
import { click as playClick, download as playDownload } from "@/lib/sounds";
import {
  type DoorPlatform,
  megabytes,
  PlatformIcon,
  type PlatformId,
} from "./platforms";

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
              <DownloadButton
                detail={file.size > 0 ? megabytes(file.size) : undefined}
                href={file.url}
                onClick={playDownload}
              >
                {file.kind}
              </DownloadButton>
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
