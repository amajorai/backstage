/**
 * Runs a job once the page has loaded and the browser has nothing to do.
 * Returns how to call it off.
 */
export function whenIdle(job: () => void): () => void {
  let idle: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    // Safari has no requestIdleCallback; there a short wait does.
    if ("requestIdleCallback" in window) {
      idle = window.requestIdleCallback(job);
    } else {
      timer = setTimeout(job, 1000);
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
    clearTimeout(timer);
  };
}
