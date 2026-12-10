// One generation in a Sessions tree: the prompt sent for it, the image it
// branches from, and the parallel image calls. Pure apart from the
// `generate` function passed in, so it is unit-tested
// (`__tests__/ai-project-generate.test.ts`).

import type { AiProjectGraph } from "@/lib/ai-project-storage";
import type { FeatureImageRequest } from "@/lib/ai-providers/images";
import type { ProviderModelRef } from "@/lib/ai-providers/settings";

/** The image a branch starts from. */
export interface BranchSource {
  nodeId: string;
  imageIndex: number;
  /** The image itself, as a data URL. */
  image: string;
}

/** Sent before the user's prompt when a branch starts from an image. */
export const BRANCH_INSTRUCTION =
  "Edit the provided image as described below. Keep its composition, subjects and style except where the description changes them.";

/** The instruction added for a branch; empty for a new tree. */
export const autoPromptFor = (branching: boolean): string =>
  branching ? BRANCH_INSTRUCTION : "";

/** The full prompt sent to the provider. */
export const promptToSend = (autoPrompt: string, prompt: string): string =>
  [autoPrompt, prompt.trim()].filter(Boolean).join(" ");

/**
 * The provider request for one image of a generation. A branch sends its
 * source image to be edited; a new tree sends no image.
 */
export const imageRequestFor = ({
  prompt,
  source,
  model,
  abortSignal,
}: {
  prompt: string;
  source: BranchSource | null;
  model: ProviderModelRef;
  abortSignal?: AbortSignal;
}): FeatureImageRequest => ({
  prompt: promptToSend(autoPromptFor(source !== null), prompt),
  ...(source ? { inputImages: [source.image] } : {}),
  model,
  abortSignal,
});

/**
 * Which image of the active generation is picked, kept inside the images it
 * has (a stale or hand-edited index falls back to its last image).
 */
export const pickedImageIndex = (graph: AiProjectGraph): number => {
  const active = graph.nodes.find((n) => n.id === graph.activeNodeId);
  const last = Math.max(0, (active?.imageCount ?? 1) - 1);
  return Math.min(Math.max(0, graph.activeImageIndex ?? 0), last);
};

/**
 * The image the next generation branches from: the picked image of the
 * picked generation, once it is read. Null for a new tree, and null while
 * the image loads or when its file is gone (see `sourceReady`).
 */
export const branchSourceFor = (
  nodeId: string | null,
  imageIndex: number,
  images: readonly (string | null)[] | undefined
): BranchSource | null => {
  const image = nodeId ? images?.[imageIndex] : null;
  return nodeId && image ? { nodeId, imageIndex, image } : null;
};

export interface GenerationOutcome {
  /** Data URLs of the images that came back, in request order. */
  images: string[];
  /** How many calls failed (stopped calls included). */
  failed: number;
  /** The first failure that was not a stop, for the user. */
  firstError: string | null;
}

/** Shown instead of the provider's network error when there is no internet. */
export const OFFLINE_MESSAGE =
  "You are offline. Connect to the internet, then generate again.";

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * What to tell the user after a generation, or null when nothing went wrong
 * (or the only failures were stops). Offline, the provider's network error
 * says little, so it is replaced by `OFFLINE_MESSAGE`.
 */
export const failureMessage = (
  outcome: GenerationOutcome,
  offline: boolean
): string | null => {
  if (!outcome.firstError) {
    return null;
  }
  const reason = offline ? OFFLINE_MESSAGE : outcome.firstError;
  return outcome.images.length > 0
    ? `${plural(outcome.failed, "image")} failed: ${reason}`
    : reason;
};

const isAbort = (err: unknown): boolean =>
  err instanceof Error &&
  (err.name === "AbortError" || err.name === "ResponseAborted");

/**
 * Runs `count` image calls at once. Calls that fail are counted, not thrown:
 * the images that did come back are kept.
 */
export async function runGenerations({
  count,
  generate,
  onImage,
}: {
  count: number;
  generate: (index: number) => Promise<string>;
  /** Called as each image arrives, with how many have arrived. */
  onImage?: (done: number) => void;
}): Promise<GenerationOutcome> {
  const results: (string | null)[] = Array.from({ length: count }, () => null);
  let done = 0;
  let failed = 0;
  let firstError: string | null = null;
  await Promise.all(
    results.map(async (_, index) => {
      try {
        results[index] = await generate(index);
        done += 1;
        onImage?.(done);
      } catch (err) {
        failed += 1;
        if (!(firstError || isAbort(err))) {
          firstError = err instanceof Error ? err.message : String(err);
        }
      }
    })
  );
  return {
    images: results.filter((image): image is string => image !== null),
    failed,
    firstError,
  };
}
