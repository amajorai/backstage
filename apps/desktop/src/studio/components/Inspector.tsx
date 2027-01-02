import { AudioSection } from "@/studio/components/AudioSection";
import { BackgroundSection } from "@/studio/components/BackgroundSection";
import { CameraSection } from "@/studio/components/CameraSection";
import { CaptionsSection } from "@/studio/components/CaptionsSection";
import { ClipSection } from "@/studio/components/ClipSection";
import { CursorSection } from "@/studio/components/CursorSection";
import { ClipAudioSection } from "@/studio/components/clip-audio-section";
import { EditStyleSection } from "@/studio/components/edit-style-section";
import { FillerWordsSection } from "@/studio/components/FillerWordsSection";
import { FrameSection } from "@/studio/components/FrameSection";
import { PresetsSection } from "@/studio/components/presets-section";
import { SilencesSection } from "@/studio/components/SilencesSection";
import { TranscriptSection } from "@/studio/components/TranscriptSection";
import { TitleSection } from "@/studio/components/title-section";
import { ZoomSection } from "@/studio/components/ZoomSection";

/** Right panel: every setting of the edit, one section each. */
export const Inspector = () => (
  <aside
    aria-label="Video settings"
    className="flex h-full flex-col overflow-y-auto"
  >
    <TitleSection />
    <ClipAudioSection />
    <ClipSection />
    <TranscriptSection />
    <SilencesSection />
    <FillerWordsSection />
    <CaptionsSection />
    <ZoomSection />
    <EditStyleSection />
    <PresetsSection />
    <BackgroundSection />
    <FrameSection />
    <CursorSection />
    <CameraSection />
    <AudioSection />
  </aside>
);
