import { useCallback, useEffect, useState } from "react";

/** Runs a job once the page has loaded and the browser has nothing to do. */
export function whenIdle(job: () => void): () => void {
  let idle: number | undefined;
  let timer: number | undefined;
  const schedule = () => {
    // Safari has no requestIdleCallback; there a short wait does.
    if ("requestIdleCallback" in window) {
      idle = window.requestIdleCallback(job);
    } else {
      timer = globalThis.setTimeout(job, 1000) as unknown as number;
    }
  };
  if (document.readyState === "complete") {
    schedule();
  } else {
    window.addEventListener("load", schedule, { once: true });
  }
  return () => {
    window.removeEventListener("load", schedule);
    if (idle !== undefined) {
      window.cancelIdleCallback(idle);
    }
    if (timer !== undefined) {
      globalThis.clearTimeout(timer);
    }
  };
}

/**
 * A part of the page that most visits never open, such as a menu or a dialog,
 * kept out of the first download. With `soon` it is fetched once the page has
 * loaded and gone quiet, so it is ready before it is asked for; `request`
 * fetches it right away and rejects when it cannot be had. `load` must be the
 * same function on every render.
 */
export function useOnDemand<T>(
  load: () => Promise<T>,
  soon: boolean
): [part: T | null, request: () => Promise<void>] {
  const [part, setPart] = useState<T | null>(null);

  const request = useCallback(async () => {
    const loaded = await load();
    // Wrapped, because React calls a bare function given to a setter.
    setPart(() => loaded);
  }, [load]);

  useEffect(() => {
    if (!soon) {
      return;
    }
    return whenIdle(() => {
      // Asked for again when it is opened, so a failure here can pass.
      request().catch(() => undefined);
    });
  }, [soon, request]);

  return [part, request];
}
