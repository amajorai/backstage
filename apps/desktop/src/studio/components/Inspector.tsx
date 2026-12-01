import { AudioSection } from "@/studio/components/AudioSection";
import { BackgroundSection } from "@/studio/components/BackgroundSection";
import { CameraSection } from "@/studio/components/CameraSection";
import { CaptionsSection } from "@/studio/components/CaptionsSection";
import { ClipSection } from "@/studio/components/ClipSection";
import { CursorSection } from "@/studio/components/CursorSection";
import { FillerWordsSection } from "@/studio/components/FillerWordsSection";
import { FrameSection } from "@/studio/components/FrameSection";
import { SilencesSection } from "@/studio/components/SilencesSection";
import { TranscriptSection } from "@/studio/components/TranscriptSection";
import { ZoomSection } from "@/studio/components/ZoomSection";

/** Right panel: every setting of the edit, one section each. */
export const Inspector = () => (
  <aside
    aria-label="Video settings"
    className="flex h-full flex-col overflow-y-auto border-border border-l bg-background"
  >
    <ClipSection />
    <TranscriptSection />
    <SilencesSection />
    <FillerWordsSection />
    <CaptionsSection />
    <ZoomSection />
    <BackgroundSection />
    <FrameSection />
    <CursorSection />
    <CameraSection />
    <AudioSection />
  </aside>
);
