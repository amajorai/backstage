import { useEffect, useState } from "react";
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

// A session's preview only changes when the session does, so one read per
// (session, last change) is enough for as long as the app runs.
const cache = new Map<string, AiProjectPreview>();

const readPreview = async (projectId: string): Promise<AiProjectPreview> => {
  const graph = await loadProjectGraph(projectId);
  const node = pickPreviewNode(graph);
  const images = node ? await loadNodeImages(projectId, node.id, 1) : [];
  return { image: images[0] ?? null, generations: graph.nodes.length };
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
      .catch((): AiProjectPreview => ({ image: null, generations: 0 }))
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
