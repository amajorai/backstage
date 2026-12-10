import { useEffect, useState } from "react";
import { pickedImageIndex } from "@/lib/ai-project-generate";
import {
  type AiGenerationNode,
  type AiProjectGraph,
  loadNodeImages,
  loadProjectGraph,
} from "@/lib/ai-project-storage";

/** What a session's card shows of the session itself. */
export interface AiProjectPreview {
  /** The session's current image, or null when nothing was generated yet. */
  image: string | null;
  /** How many generations (versions and branches) the session holds. */
  generations: number;
  /** The newest prompt written in the session, or null when there is none. */
  prompt: string | null;
}

/**
 * The generation a session is shown by: the one that is open in it, else the
 * newest one. Generations whose images were not saved are skipped.
 */
export const pickPreviewNode = (
  graph: AiProjectGraph
): AiGenerationNode | null => {
  const withImages = graph.nodes.filter((node) => node.imageCount > 0);
  if (withImages.length === 0) {
    return null;
  }
  const active = withImages.find((node) => node.id === graph.activeNodeId);
  return (
    active ??
    withImages.reduce((newest, node) =>
      node.timestamp > newest.timestamp ? node : newest
    )
  );
};

/**
 * Which image of `node` the card shows: the one picked in the session when
 * `node` is the open generation, else its first.
 */
export const previewImageIndex = (
  graph: AiProjectGraph,
  node: AiGenerationNode
): number => (node.id === graph.activeNodeId ? pickedImageIndex(graph) : 0);

/** The newest prompt the session holds, typed or suggested, trimmed. */
export const latestPrompt = (graph: AiProjectGraph): string | null => {
  let newest: AiGenerationNode | null = null;
  for (const node of graph.nodes) {
    const text = (node.prompt || node.autoPrompt).trim();
    if (text && (!newest || node.timestamp > newest.timestamp)) {
      newest = node;
    }
  }
  return newest ? (newest.prompt || newest.autoPrompt).trim() : null;
};

/**
 * Where a session's cover starts along the accent gradient, from 0 to 100,
 * read from its id. The same session always opens on the same colours, and
 * sessions side by side open on different ones.
 */
export const coverPosition = (projectId: string): number => {
  let hash = 0;
  for (const char of projectId) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 1_000_003;
  }
  return Math.round(((hash % 1000) / 1000) * 1000) / 10;
};

// A session's preview only changes when the session does, so one read per
// (session, last change) is enough for as long as the app runs.
const cache = new Map<string, AiProjectPreview>();

const readPreview = async (projectId: string): Promise<AiProjectPreview> => {
  const graph = await loadProjectGraph(projectId);
  const node = pickPreviewNode(graph);
  const index = node ? previewImageIndex(graph, node) : 0;
  const images = node
    ? await loadNodeImages(projectId, node.id, index + 1)
    : [];
  return {
    // The picked image, or another one of the generation when its file is
    // missing.
    image: images[index] ?? images.find((src) => src !== null) ?? null,
    generations: graph.nodes.length,
    prompt: latestPrompt(graph),
  };
};

/** The preview of one session. Null while it is being read from disk. */
export function useAiProjectPreview(
  projectId: string,
  updatedAt: number
): AiProjectPreview | null {
  const key = `${projectId}:${updatedAt}`;
  const [preview, setPreview] = useState<AiProjectPreview | null>(
    () => cache.get(key) ?? null
  );

  useEffect(() => {
    const cached = cache.get(key);
    if (cached) {
      setPreview(cached);
      return;
    }
    let cancelled = false;
    readPreview(projectId)
      .catch(
        (): AiProjectPreview => ({ image: null, generations: 0, prompt: null })
      )
      .then((next) => {
        cache.set(key, next);
        if (!cancelled) {
          setPreview(next);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [key, projectId]);

  return preview;
}
