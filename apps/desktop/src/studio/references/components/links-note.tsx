// What the page says about links and Gemini: that they wait for the user's
// agreement, a key or a limit, and how to take the agreement back.

import { Button } from "@repo/ui/button";
import { Settings } from "lucide-react";
import type { ReactNode } from "react";
import { countLabel } from "@/lib/count-label";
import { click as playClick, dialogOpen as playDialogOpen } from "@/lib/sounds";
import { useAiSettingsStore } from "@/stores/use-ai-settings-store";
import { openSettings } from "@/stores/use-settings-dialog-store";
import { askWatchConsent } from "@/studio/references/components/links-ui-store";
import { useWatchConsentStore } from "@/studio/references/links/watch-consent";
import { watchQueue } from "@/studio/references/links/watch-queue";
import type { WaitReason } from "@/studio/references/links/watch-video";
import {
  type LinksPause,
  useReadingStore,
} from "@/studio/references/reading-store";
import { useReferenceCollectionsStore } from "@/studio/references/references-store";
import type { VideoReference } from "@/studio/references/types";

const PAUSES: Record<WaitReason, string> = {
  choice: "Links wait until you let Gemini watch them.",
  key: "Links wait for your Gemini key.",
  minute: "Your Gemini key has reached Google's limit for now.",
  day: "Your Gemini key has reached Google's limit for today.",
  offline: "Google cannot be reached. Check your internet connection.",
  busy: "Google could not answer.",
};

const waitsForGemini = ({ source, status }: VideoReference): boolean =>
  source.type === "link" &&
  source.videoId !== undefined &&
  (status === "waiting" || status === "reading");

const timeOf = (at: number): string =>
  new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const Note = ({ text, action }: { text: string; action: ReactNode }) => (
  <output className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl bg-muted/60 px-4 py-3">
    <span className="min-w-0 flex-1 basis-60 text-[13px]">{text}</span>
    {action}
  </output>
);

const PauseNote = ({ pause }: { pause: LinksPause }) => {
  const hasKey = useAiSettingsStore((state) => state.keyed.google === true);
  if (pause.until === null) {
    return (
      <Note
        action={
          <Button
            onClick={() => {
              playClick();
              openSettings("ai");
            }}
            size="sm"
            variant="secondary"
          >
            <Settings />
            {hasKey ? "Check the Gemini key" : "Set up the Gemini key"}
          </Button>
        }
        text={
          hasKey
            ? "Google did not accept your Gemini key, so your YouTube links wait."
            : "Gemini watches your YouTube links with your own Gemini key. They wait for it."
        }
      />
    );
  }
  return (
    <Note
      action={
        <Button
          onClick={() => {
            playClick();
            watchQueue.tryNow();
          }}
          size="sm"
          variant="secondary"
        >
          Try now
        </Button>
      }
      text={`${PAUSES[pause.reason]} Your links wait; the next try is at ${timeOf(pause.until)}.`}
    />
  );
};

export const LinksNote = () => {
  const waiting = useReferenceCollectionsStore(
    (state) =>
      state.presets.flatMap(({ value }) =>
        value.references.filter(waitsForGemini)
      ).length
  );
  const agreed = useWatchConsentStore((state) => state.choice === "agreed");
  const pause = useReadingStore((state) => state.linksPaused);

  if (!agreed) {
    return waiting > 0 ? (
      <Note
        action={
          <Button
            onClick={() => {
              playDialogOpen();
              askWatchConsent();
            }}
            size="sm"
            variant="secondary"
          >
            See what is sent
          </Button>
        }
        text={`${countLabel(waiting, "YouTube link")} ${waiting === 1 ? "waits" : "wait"}. Gemini can watch ${waiting === 1 ? "it" : "them"} after you agree.`}
      />
    ) : null;
  }
  return (
    <>
      {pause && waiting > 0 ? <PauseNote pause={pause} /> : null}
      <p className="flex flex-wrap items-center gap-x-2 px-1 text-muted-foreground text-xs">
        Gemini may watch your YouTube links.
        <button
          className="rounded-sm text-foreground underline underline-offset-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
          onClick={() => {
            playClick();
            useWatchConsentStore.getState().choose("declined");
          }}
          type="button"
        >
          Stop sending them
        </button>
      </p>
    </>
  );
};
