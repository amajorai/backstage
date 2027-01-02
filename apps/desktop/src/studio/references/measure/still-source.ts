// Loads stills for the measuring, keeps the last few at hand, and is the one
// place that stops when the caller asks and lets the window breathe.

import type { FrameSample } from "@/studio/lib/native-reference";

export interface StillSource {
  /** The pixels of a still; null when it could not be read. */
  load: (frame: FrameSample) => Promise<ImageData | null>;
  /** Lets other work run, and throws when the caller stopped the job. */
  breathe: () => Promise<void>;
  signal: AbortSignal | undefined;
}

const KEPT = 8;

/** One turn of the event loop; a timer would wait a second when hidden. */
const nextTurn = (): Promise<void> =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

/** Whether an error says the job was stopped, rather than that it failed. */
export const isStop = (
  error: unknown,
  signal: AbortSignal | undefined
): boolean =>
  signal?.aborted === true ||
  (error instanceof Error && error.name === "AbortError");

export const createStillSource = (
  loadFrame: (name: string) => Promise<ImageData>,
  signal?: AbortSignal
): StillSource => {
  const kept = new Map<string, ImageData>();
  return {
    signal,
    load: async ({ name }) => {
      signal?.throwIfAborted();
      const known = kept.get(name);
      if (known) {
        return known;
      }
      try {
        const image = await loadFrame(name);
        kept.set(name, image);
        const [oldest] = kept.keys();
        if (kept.size > KEPT && oldest !== undefined) {
          kept.delete(oldest);
        }
        return image;
      } catch (error) {
        if (isStop(error, signal)) {
          throw error;
        }
        return null;
      }
    },
    breathe: async () => {
      await nextTurn();
      signal?.throwIfAborted();
    },
  };
};
