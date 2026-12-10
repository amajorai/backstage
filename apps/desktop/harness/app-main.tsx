// The whole desktop app in a browser tab, with example images and recordings
// (see make-fixtures.ts and app-mocks.ts). Dev only. Stores are exposed on
// `window.__stores` so a script can open tabs, splits and dialogs directly.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { appCommand } from "./app-mocks";
import { installSessionsMocks } from "./sessions-mocks";
import { installTauriMocks } from "./tauri-mocks";
import "../src/index.css";

installTauriMocks(appCommand);
// The Sessions page's sessions, files, image key and image calls.
const sessionsMocks = installSessionsMocks();

const theme = new URLSearchParams(window.location.search).get("theme");
localStorage.setItem("backstage:theme", theme ?? "dark");
document.documentElement.classList.toggle("dark", theme !== "light");

const start = async (): Promise<void> => {
  await sessionsMocks;
  const [
    { default: App },
    { useTabsStore },
    { useGalleryStore },
    { useRecordingsStore },
    { useLicenseStore },
    { useAppSettingsStore },
    studioUi,
    { recorderStore },
  ] = await Promise.all([
    import("../src/App"),
    import("../src/stores/use-tabs-store"),
    import("../src/stores/use-gallery-store"),
    import("../src/stores/use-recordings-store"),
    import("../src/stores/use-license-store"),
    import("../src/stores/use-app-settings-store"),
    import("../src/studio/stores/studio-ui-store"),
    import("../src/studio/stores/recorder-store"),
  ]);
  (window as unknown as Record<string, unknown>).__stores = {
    tabs: useTabsStore,
    gallery: useGalleryStore,
    recordings: useRecordingsStore,
    license: useLicenseStore,
    settings: useAppSettingsStore,
    studioUi,
    recorder: recorderStore,
  };
  const rootElement = document.getElementById("root");
  if (!rootElement) {
    throw new Error("Root element not found");
  }
  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
};

start();
