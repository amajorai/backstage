import type { ReactElement } from "react";
import { CaptureErrorBoundary } from "@/capture/capture-error-boundary";
import { useOverlaySession } from "@/capture/overlay/overlay-ui";
import { RecordWindowPick } from "@/capture/overlay/RecordWindowPick";
import { RecordAreaSelect } from "@/capture/overlay/record-area-select";
import { ScreenshotSelect } from "@/capture/overlay/screenshot-select";
import { STUDIO_ACCENT } from "@/studio/components/studio-theme";
import { screenshotCancel } from "@/studio/lib/capture-native";

/**
 * The selection overlay window. It covers exactly one display and shows one
 * session at a time; every new session starts from scratch (keyed by id).
 */
export const OverlayApp = () => {
  const session = useOverlaySession();
  if (!session) {
    return null;
  }
  let body: ReactElement;
  if (session.purpose === "screenshot") {
    body = <ScreenshotSelect session={session} />;
  } else if (session.mode === "window") {
    body = <RecordWindowPick session={session} />;
  } else {
    body = <RecordAreaSelect session={session} />;
  }
  return (
    <div className={`font-sans ${STUDIO_ACCENT}`}>
      {/* A session that cannot be drawn ends like one that was cancelled. */}
      <CaptureErrorBoundary
        key={session.sessionId}
        onFailed={() => screenshotCancel(session.sessionId)}
      >
        {body}
      </CaptureErrorBoundary>
    </div>
  );
};
