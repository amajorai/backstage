// First: stops zod probing for eval, which the CSP blocks.
import "./lib/zod-no-eval";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { AppErrorBoundary } from "./components/app-error-boundary";
import "./index.css";
import { startErrorCapture } from "./lib/error-capture";
import { startGlassCheck } from "./lib/glass";
import { watchKeysFirst } from "./lib/shortcut-recording";

startErrorCapture();
// Before the app renders: its own key listeners have to come after this one.
watchKeysFirst();

// Disable right-click context menu for native desktop feel
document.addEventListener("contextmenu", (e) => e.preventDefault());

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element not found");
}

startGlassCheck();

createRoot(rootElement).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
