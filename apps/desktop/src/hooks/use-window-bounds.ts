import {
  availableMonitors,
  getCurrentWindow,
  LogicalPosition,
  LogicalSize,
} from "@tauri-apps/api/window";
import { load } from "@tauri-apps/plugin-store";
import { useEffect, useRef } from "react";
import {
  fitSizeToMonitors,
  isReachablePosition,
  isUsableBounds,
  readWindowBounds,
  type WindowBounds,
} from "@/lib/window-bounds";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

const STORE_NAME = "settings.json";
const BOUNDS_KEY = "window_bounds";

async function saveBounds(bounds: WindowBounds) {
  const store = await load(STORE_NAME, { defaults: {}, autoSave: true });
  await store.set(BOUNDS_KEY, bounds);
  await store.save();
}

async function loadBounds(): Promise<unknown> {
  const store = await load(STORE_NAME, { defaults: {}, autoSave: false });
  return store.get(BOUNDS_KEY);
}

/**
 * Puts the window back where it was. The position is restored only when the
 * window would still be reachable there (the monitor may be gone); the size
 * is restored either way, no larger than the biggest monitor.
 */
async function restoreBounds(bounds: WindowBounds) {
  const win = getCurrentWindow();
  let size = { width: bounds.width, height: bounds.height };
  try {
    const [scale, monitors] = await Promise.all([
      win.scaleFactor(),
      availableMonitors(),
    ]);
    const rects = monitors.map((monitor) => ({
      x: monitor.position.x,
      y: monitor.position.y,
      width: monitor.size.width,
      height: monitor.size.height,
    }));
    size = fitSizeToMonitors(bounds, scale, rects);
    if (isReachablePosition(bounds, scale, rects)) {
      await win.setPosition(new LogicalPosition(bounds.x, bounds.y));
    }
  } catch {
    // The window stays where the system put it.
  }
  await win.setSize(new LogicalSize(size.width, size.height)).catch(() => {});
}

// Restore must happen exactly once per process. A component-level ref resets on
// remount; if the hook ever remounts (e.g. the app tree is torn down and
// rebuilt), re-running setSize/setPosition would un-maximize a maximized
// window. This module-level latch encodes the real "restore once" invariant.
let hasRestored = false;

export function useWindowBounds() {
  const rememberWindowBounds = useAppSettingsStore(
    (s) => s.rememberWindowBounds
  );
  const isInitialLoadDone = useAppSettingsStore((s) => s.isInitialLoadDone);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore bounds once settings are loaded
  useEffect(() => {
    if (!isInitialLoadDone || hasRestored) return;
    hasRestored = true;

    if (!rememberWindowBounds) return;

    loadBounds()
      .then((bounds) => {
        if (isUsableBounds(bounds)) return restoreBounds(bounds);
      })
      .catch(() => {});
  }, [isInitialLoadDone, rememberWindowBounds]);

  // Save bounds on resize/move (debounced)
  useEffect(() => {
    if (!rememberWindowBounds) return;

    const win = getCurrentWindow();

    const debouncedSave = () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(async () => {
        try {
          // A minimized window reports a position far off screen and no size.
          if (await win.isMinimized()) return;
          const bounds = await readWindowBounds(win);
          if (isUsableBounds(bounds)) await saveBounds(bounds);
        } catch {
          // Window may be closing or not ready
        }
      }, 500);
    };

    const unlistenResizePromise = win.onResized(debouncedSave);
    const unlistenMovePromise = win.onMoved(debouncedSave);

    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      unlistenResizePromise.then((unlisten) => unlisten());
      unlistenMovePromise.then((unlisten) => unlisten());
    };
  }, [rememberWindowBounds]);
}
