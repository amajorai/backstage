// The notes above the lists: why they cannot be changed, and that reading
// waits for the video tools.

import { Button } from "@repo/ui/button";
import { Download, TriangleAlert } from "lucide-react";
import type { PresetsLock } from "@/lib/presets/create-preset-store";
import { click as playClick } from "@/lib/sounds";
import { useReadingStore } from "@/studio/references/reading-store";
import { openRecorder } from "@/studio/stores/studio-ui-store";

const LOCK_NOTES: Record<PresetsLock, string> = {
  newer:
    "Saved by a newer version of Backstage. Update the app to change anything here.",
  unreadable:
    "Your saved list could not be read, so it is not changed. Restart Backstage to try again.",
};

export const LockNote = ({ lock }: { lock: PresetsLock | null }) =>
  lock ? (
    <output className="flex items-start gap-2 rounded-2xl bg-muted/60 px-4 py-3 text-[13px]">
      <TriangleAlert
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-amber-500"
      />
      {LOCK_NOTES[lock]}
    </output>
  ) : null;

/** Shown while videos wait because ffmpeg is not set up. */
export const ToolsMissingNote = () => {
  const toolsMissing = useReadingStore((state) => state.toolsMissing);
  if (!toolsMissing) {
    return null;
  }
  return (
    <output className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl bg-muted/60 px-4 py-3">
      <span className="min-w-0 flex-1 basis-60 text-[13px]">
        Your videos wait for the video tools. They are downloaded once; reading
        starts when you close that window.
      </span>
      <Button
        onClick={() => {
          playClick();
          openRecorder();
        }}
        size="sm"
        variant="secondary"
      >
        <Download />
        Set up the video tools
      </Button>
    </output>
  );
};
