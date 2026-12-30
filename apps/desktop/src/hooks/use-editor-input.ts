// The open image as input for the image model: whole, by layer, or not at all.
import { useCallback, useEffect, useMemo, useState } from "react";
import { type CanvasSize, renderToDataUrl } from "@/lib/image-generation";
import { withItem } from "@/lib/toggle-in-set";
import type { Layer } from "@/stores/use-editor-store";

export type EditorInputMode = "none" | "composite" | "layers";
export type EditorInput = ReturnType<typeof useEditorInput>;

export function useEditorInput(
  layers: Layer[] | null,
  { height, width }: CanvasSize
) {
  const [mode, setMode] = useState<EditorInputMode>(
    layers ? "composite" : "none"
  );
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    new Set()
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  /** The layers that are sent. */
  const chosen = useMemo(() => {
    if (!layers || mode === "none") {
      return [];
    }
    return mode === "composite"
      ? layers
      : layers.filter((l) => selectedIds.has(l.id));
  }, [layers, mode, selectedIds]);
  const isSent = mode === "composite" ? layers !== null : chosen.length > 0;

  useEffect(() => {
    if (!isSent) {
      setPreviewUrl(null);
      return;
    }
    let cancelled = false;
    renderToDataUrl(chosen, { height, width }).then((url) => {
      if (!cancelled) {
        setPreviewUrl(url);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [chosen, height, isSent, width]);

  /** One picture of the canvas, or one for each chosen layer. */
  const render = (): Promise<string[]> => {
    const pictures = mode === "layers" ? chosen.map((l) => [l]) : [chosen];
    return Promise.all(
      (isSent ? pictures : []).map((l) => renderToDataUrl(l, { height, width }))
    );
  };

  const toggleLayer = useCallback(
    (id: string, selected: boolean) =>
      setSelectedIds((prev) => withItem(prev, id, selected)),
    []
  );

  let count = 0;
  if (isSent) {
    count = mode === "layers" ? chosen.length : 1;
  }
  return {
    count,
    layers: layers ?? [],
    mode,
    previewUrl,
    render,
    selectedIds,
    setMode,
    toggleLayer,
  };
}
