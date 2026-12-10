import { useEffect, useRef, useState } from "react";
import { type AiProjectGraph, loadNodeImages } from "@/lib/ai-project-storage";

/**
 * The images of every generation in a session's tree, read from disk once
 * per generation. A generation missing from the map is still loading; a null
 * entry is an image whose file is gone.
 */
export function useSessionImages(
  projectId: string,
  graph: AiProjectGraph | null
): ReadonlyMap<string, (string | null)[]> {
  const [images, setImages] = useState<Map<string, (string | null)[]>>(
    () => new Map()
  );
  const session = useRef({ projectId, requested: new Set<string>() });

  useEffect(() => {
    if (session.current.projectId !== projectId) {
      session.current = { projectId, requested: new Set() };
      setImages(new Map());
    }
    if (!graph) {
      return;
    }
    const current = session.current;
    for (const node of graph.nodes) {
      if (current.requested.has(node.id)) {
        continue;
      }
      current.requested.add(node.id);
      loadNodeImages(projectId, node.id, node.imageCount)
        .catch(() => Array.from({ length: node.imageCount }, () => null))
        .then((loaded) => {
          if (session.current === current) {
            setImages((prev) => new Map(prev).set(node.id, loaded));
          }
        });
    }
  }, [projectId, graph]);

  return images;
}
