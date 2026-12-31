// The errors and promises nobody caught in a window, for its reports. On its
// own, without a store, so the small capture windows can use it too.

import type { reportUncaught } from "@/lib/problem-report";

type Report = typeof reportUncaught;

/** Reports what `target` did not catch. Returns the way to stop. */
export function listenForErrors(
  target: EventTarget,
  report: Report
): () => void {
  const onError = (event: Event): void => {
    const { error, message } = event as ErrorEvent;
    report("error", error ?? message);
  };
  const onRejection = (event: Event): void => {
    report("rejection", (event as PromiseRejectionEvent).reason);
  };
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}
