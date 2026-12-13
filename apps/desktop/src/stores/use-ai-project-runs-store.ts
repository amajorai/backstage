// Image generations running in Sessions, per session. They live outside the
// page, so leaving a session (or switching tabs) does not lose images that
// were already paid for: they are saved into their session when they land.

import { toast } from "@yusufceng1z/ding-react";
import { create } from "zustand";
import {
  autoPromptFor,
  type BranchSource,
  failureMessage,
  imageRequestFor,
  OFFLINE_MESSAGE,
  runGenerations,
} from "@/lib/ai-project-generate";
import { generateFeatureImage } from "@/lib/ai-providers/images";
import type { ProviderModelRef } from "@/lib/ai-providers/settings";
import { base64ToDataUrl } from "@/lib/gemini-image";
import { beginJob } from "@/lib/updates/running-jobs";
import {
  SessionDeletedError,
  useAiProjectStore,
} from "@/stores/use-ai-project-store";

export interface GenerationRequest {
  projectId: string;
  prompt: string;
  count: number;
  model: ProviderModelRef;
  /** Null starts a new tree. */
  source: BranchSource | null;
}

export interface GenerationRun {
  done: number;
  total: number;
  /** True for a branch, false for a new tree. */
  branching: boolean;
}

interface RunsStore {
  runs: Record<string, GenerationRun>;
  /** The last failure per session, until the next run or a dismiss. */
  errors: Record<string, string>;
  start: (request: GenerationRequest) => Promise<void>;
  stop: (projectId: string) => void;
  dismissError: (projectId: string) => void;
}

const controllers = new Map<string, AbortController>();

const without = <T>(record: Record<string, T>, key: string) => {
  const { [key]: _removed, ...rest } = record;
  return rest;
};

const isOffline = (): boolean =>
  typeof navigator !== "undefined" && navigator.onLine === false;

export const useAiProjectRunsStore = create<RunsStore>((set, get) => ({
  runs: {},
  errors: {},

  start: async ({ projectId, prompt, count, model, source }) => {
    if (get().runs[projectId]) {
      return;
    }
    if (isOffline()) {
      set((s) => ({ errors: { ...s.errors, [projectId]: OFFLINE_MESSAGE } }));
      return;
    }
    const controller = new AbortController();
    controllers.set(projectId, controller);
    set((s) => ({
      runs: {
        ...s.runs,
        [projectId]: { done: 0, total: count, branching: source !== null },
      },
      errors: without(s.errors, projectId),
    }));
    const endJob = beginJob("An image generation");
    const autoPrompt = autoPromptFor(source !== null);
    try {
      const outcome = await runGenerations({
        count,
        generate: async () => {
          const result = await generateFeatureImage(
            imageRequestFor({
              prompt,
              source,
              model,
              abortSignal: controller.signal,
            })
          );
          return base64ToDataUrl(result.imageBase64, result.mimeType);
        },
        onImage: (done) =>
          set((s) => {
            const run = s.runs[projectId];
            return run
              ? { runs: { ...s.runs, [projectId]: { ...run, done } } }
              : s;
          }),
      });
      if (outcome.images.length > 0) {
        await useAiProjectStore.getState().addGeneration({
          projectId,
          images: outcome.images,
          prompt: prompt.trim(),
          autoPrompt,
          model: model.modelId,
          parentNodeId: source?.nodeId ?? null,
          parentImageIndex: source?.imageIndex,
        });
      }
      const message = failureMessage(outcome, isOffline());
      if (message) {
        set((s) => ({ errors: { ...s.errors, [projectId]: message } }));
      }
    } catch (err) {
      // A session deleted while its images were on their way: the user
      // asked for that, so there is nothing to report.
      if (err instanceof SessionDeletedError) {
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      set((s) => ({ errors: { ...s.errors, [projectId]: message } }));
      toast.error("The generated images could not be saved");
    } finally {
      endJob();
      controllers.delete(projectId);
      set((s) => ({ runs: without(s.runs, projectId) }));
    }
  },

  stop: (projectId) => {
    controllers.get(projectId)?.abort();
  },

  dismissError: (projectId) =>
    set((s) => ({ errors: without(s.errors, projectId) })),
}));
