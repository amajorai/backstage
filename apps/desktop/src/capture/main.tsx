// Entry of the two capture windows (`capture.html`): `#hud` is the capture
// toolbar, `#overlay` the selection overlay. Kept small on purpose: no App,
// no main stores, no heavy libraries, so a prewarmed window is instant.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CaptureErrorBoundary } from "@/capture/capture-error-boundary";
import { capturePage, startCaptureErrors } from "@/capture/capture-errors";
import { HudApp } from "@/capture/hud/hud-app";
import { ToolbarFailed } from "@/capture/hud/toolbar-failed";
import { OverlayApp } from "@/capture/overlay/overlay-app";
import { overlayHide } from "@/studio/lib/capture-native";
import "@/index.css";

const page = capturePage(window.location.hash);
startCaptureErrors(page);

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element not found");
}

createRoot(rootElement).render(
  <StrictMode>
    {page === "capture-overlay" ? (
      // A broken overlay must not stay over the screen.
      <CaptureErrorBoundary onFailed={overlayHide}>
        <OverlayApp />
      </CaptureErrorBoundary>
    ) : (
      <CaptureErrorBoundary
        fallback={(retry) => <ToolbarFailed onRetry={retry} />}
      >
        <HudApp />
      </CaptureErrorBoundary>
    )}
  </StrictMode>
);
