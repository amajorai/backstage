import { AudioSection } from "@/studio/components/AudioSection";
import { BackgroundSection } from "@/studio/components/BackgroundSection";
import { CameraSection } from "@/studio/components/CameraSection";
import { ClipSection } from "@/studio/components/ClipSection";
import { CursorSection } from "@/studio/components/CursorSection";
import { FrameSection } from "@/studio/components/FrameSection";
import { ZoomSection } from "@/studio/components/ZoomSection";

/** Right panel: every setting of the edit, one section each. */
export const Inspector = () => (
  <aside
    aria-label="Video settings"
    className="flex h-full flex-col overflow-y-auto border-border border-l bg-background"
  >
    <ClipSection />
    <ZoomSection />
    <BackgroundSection />
    <FrameSection />
    <CursorSection />
    <CameraSection />
    <AudioSection />
  </aside>
);
