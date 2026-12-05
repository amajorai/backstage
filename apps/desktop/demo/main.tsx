// The whole desktop app in a browser tab, for the "try it" demo on the
// landing page. The Rust side is played by runtime/, the example work comes
// from public/seed/, and nothing a visitor does leaves their browser tab.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installDemoFonts, loadDemoFonts } from "./runtime/fonts";
import { demoHost } from "./runtime/host";
import { installDemoRuntime } from "./runtime/install";
import { seedStore } from "./runtime/plugins";
import { loadSeed, saveSeed } from "./runtime/seed";
import { loadSqlite } from "./runtime/sql";
import "../src/index.css";

installDemoRuntime();
installDemoFonts();

const theme =
  new URLSearchParams(window.location.search).get("theme") === "light"
    ? "light"
    : "dark";

seedStore("settings.json", {
  onboarding_completed: true,
  app_theme: theme,
  // No tracking, logs or update checks from a demo.
  analytics_enabled: false,
  logging_enabled: false,
  auto_check_for_updates: false,
  persist_tabs: false,
  remember_window_bounds: false,
});

const start = async (): Promise<void> => {
  await Promise.all([loadSqlite(), loadDemoFonts()]);
  await loadSeed();
  const [{ default: App }, { DemoChrome }] = await Promise.all([
    import("../src/App"),
    import("./demo-chrome"),
  ]);
  if (import.meta.env.DEV) {
    // Tools for making the example data (see seed-build.ts).
    (window as unknown as Record<string, unknown>).__demo = {
      buildSeed: async () => (await import("./seed-build")).buildSeed(),
      saveSeed,
    };
  }
  const rootElement = document.getElementById("root");
  if (!rootElement) {
    throw new Error("Root element not found");
  }
  createRoot(rootElement).render(
    <StrictMode>
      <App />
      <DemoChrome />
    </StrictMode>
  );
};

const RETRIED = "backstage-demo:retried";

start().then(
  () => sessionStorage.removeItem(RETRIED),
  (error: unknown) => {
    console.error(error);
    // A file that failed to load (a new deploy, a dropped connection) usually
    // loads on a second try, so reload once before giving up.
    if (!sessionStorage.getItem(RETRIED)) {
      sessionStorage.setItem(RETRIED, "1");
      window.location.reload();
      return;
    }
    sessionStorage.removeItem(RETRIED);
    // Nothing of the app is on screen yet, so say it in plain words.
    document.body.textContent =
      "The demo could not start. Reload the page to try again.";
    demoHost.failed();
  }
);
