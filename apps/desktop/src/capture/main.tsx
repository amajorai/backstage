// Entry of the two capture windows (`capture.html`): `#hud` is the capture
// toolbar, `#overlay` the selection overlay. Kept small on purpose: no App,
// no main stores, no heavy libraries, so a prewarmed window is instant.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HudApp } from "@/capture/hud/hud-app";
import { OverlayApp } from "@/capture/overlay/overlay-app";
import "@/index.css";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element not found");
}

createRoot(rootElement).render(
  <StrictMode>
    {window.location.hash === "#overlay" ? <OverlayApp /> : <HudApp />}
  </StrictMode>
);
