"use client";

import { useEffect, useState } from "react";
import { CallSheets } from "./call-sheets";
import { DoorAlley } from "./door-alley";
import { FirstNight } from "./first-night";
import {
  type DoorPlatform,
  detectPlatform,
  type PlatformId,
} from "./platforms";

/**
 * The download page below the nav: the alley of doors, the call sheets and
 * the first steps. It works out which platform the visitor is on, so their
 * door stands ajar and their sheet is marked.
 */
export function StageDoor({
  githubUrl,
  platforms,
  released,
  version,
}: {
  githubUrl: string;
  platforms: DoorPlatform[];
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
      <DoorAlley
        githubUrl={githubUrl}
        platforms={platforms}
        version={hasRelease ? version : ""}
        yours={yours}
      />
      <CallSheets
        githubUrl={githubUrl}
        platforms={platforms}
        summary={
          hasRelease && released
            ? `${version}, released ${released}`
            : "Every file in the release"
        }
        yours={yours}
      />
      <FirstNight />
    </div>
  );
}
