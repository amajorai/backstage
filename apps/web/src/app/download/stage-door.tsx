"use client";

import { useEffect, useState } from "react";
import { CallSheets } from "./call-sheets";
import { DownloadHero } from "./download-hero";
import { FirstNight } from "./first-night";
import {
  type DoorPlatform,
  detectPlatform,
  type PlatformId,
} from "./platforms";
import { ReleaseDay, releaseDay } from "./release-day";

/**
 * The download page below the nav: the big button, every file and the
 * first steps. It works out which platform the visitor is on, so the big
 * button and the marked card are theirs.
 */
export function StageDoor({
  githubUrl,
  platforms,
  released,
  version,
}: {
  githubUrl: string;
  platforms: DoorPlatform[];
  /** When the release came out, as GitHub writes it; "" when unknown. */
  released: string;
  version: string;
}) {
  const [yours, setYours] = useState<PlatformId | null>(null);
  const hasRelease = platforms.some((platform) => platform.files.length > 0);

  useEffect(() => {
    setYours(detectPlatform());
  }, []);

  return (
    <div className="sd">
      <DownloadHero
        githubUrl={githubUrl}
        platforms={platforms}
        version={hasRelease ? version : ""}
        yours={yours}
      />
      <CallSheets
        githubUrl={githubUrl}
        platforms={platforms}
        summary={
          hasRelease && releaseDay(released) ? (
            <>
              {version}, released <ReleaseDay iso={released} />
            </>
          ) : (
            "Every file in the release"
          )
        }
        yours={yours}
      />
      <FirstNight />
    </div>
  );
}
