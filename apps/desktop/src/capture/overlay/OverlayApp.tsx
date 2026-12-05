import type { ReactElement } from "react";
import { useOverlaySession } from "@/capture/overlay/overlay-ui";
import { RecordAreaSelect } from "@/capture/overlay/RecordAreaSelect";
import { RecordWindowPick } from "@/capture/overlay/RecordWindowPick";
import { ScreenshotSelect } from "@/capture/overlay/ScreenshotSelect";
import { STUDIO_ACCENT } from "@/studio/components/studio-theme";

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
    body = <ScreenshotSelect key={session.sessionId} session={session} />;
  } else if (session.mode === "window") {
    body = <RecordWindowPick key={session.sessionId} session={session} />;
  } else {
    body = <RecordAreaSelect key={session.sessionId} session={session} />;
  }
  return <div className={`font-sans ${STUDIO_ACCENT}`}>{body}</div>;
};
