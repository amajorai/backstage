import { useEffect, useState } from "react";
import { loadOnce } from "@/lib/load-once";

/** Long enough for the first screen and its pictures on a slow computer. */
const FIRST_SCREEN_MS = 3000;
const IDLE_LIMIT_MS = 5000;

const afterStart = loadOnce(async () => {
  await new Promise<void>((done) => {
    setTimeout(done, FIRST_SCREEN_MS);
  });
  // WebKit (the macOS app) has no idle callback; the wait above is enough.
  if (typeof window.requestIdleCallback === "function") {
    await new Promise<void>((done) => {
      window.requestIdleCallback(() => done(), { timeout: IDLE_LIMIT_MS });
    });
  }
  return true;
});

/**
 * False while the app starts, true from the first quiet moment after its
 * first screen. For work the first screen can do without.
 */
export const useAfterStart = (): boolean => {
  const [started, setStarted] = useState(() => afterStart.current() === true);
  useEffect(() => {
    let live = true;
    afterStart.load().then(
      () => {
        if (live) {
          setStarted(true);
        }
      },
      () => undefined
    );
    return () => {
      live = false;
    };
  }, []);
  return started;
};
