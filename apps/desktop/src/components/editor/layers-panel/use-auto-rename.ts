// Naming layers after what they show.
import { toast } from "@yusufceng1z/ding-react";
import { useCallback, useState } from "react";
import { generateThumbnailName } from "@/lib/ai-providers/rename";
import { textNotReadyReason } from "@/lib/ai-providers/text";
import { useEditorStoreApi } from "@/stores/editor-store-context";
import type { EditorStore, Layer } from "@/stores/use-editor-store";

const NAME_LENGTH = 40;

/** The picture that names a layer, or null for one without a picture. */
function pictureOf(layer: Layer): string | null {
  if (layer.type === "image" || layer.type === "draw") {
    return layer.dataUrl;
  }
  return layer.type === "animated-image" ? (layer.frames[0] ?? null) : null;
}

/** The name of a layer that needs no AI for it. */
function plainName(layer: Layer): string | null {
  if (layer.type === "text") {
    return layer.text.slice(0, NAME_LENGTH).trim() || "Text Layer";
  }
  return layer.type === "shape" ? `${layer.fill} ${layer.shapeType}` : null;
}

/**
 * Gives the layers their new names as one undo step. A layer that was
 * deleted while the AI thought about it is left out.
 */
export function applyLayerNames(
  store: EditorStore,
  names: ReadonlyMap<string, string>
): void {
  const { layers, pushHistory, updateLayer } = store.getState();
  const renamed = layers.filter(
    (layer) => names.has(layer.id) && names.get(layer.id) !== layer.name
  );
  if (renamed.length === 0) {
    return;
  }
  pushHistory(renamed.length === 1 ? "Rename Layer" : "Rename Layers");
  for (const { id } of renamed) {
    updateLayer(id, { name: names.get(id) });
  }
}

export function useAutoRename() {
  const editorStore = useEditorStoreApi();
  const [isRenaming, setIsRenaming] = useState(false);

  const handleAutoRenameActive = useCallback(async () => {
    const { activeLayerIds, layers } = editorStore.getState();
    const layer = layers.find((l) => activeLayerIds.includes(l.id));
    if (!layer) {
      return;
    }
    const plain = plainName(layer);
    if (plain) {
      applyLayerNames(editorStore, new Map([[layer.id, plain]]));
      toast.success("Layer renamed");
      return;
    }
    const picture = pictureOf(layer);
    if (!picture) {
      toast.info("Auto-rename not supported for this layer type");
      return;
    }
    const notReady = await textNotReadyReason();
    if (notReady) {
      toast.error(notReady);
      return;
    }

    setIsRenaming(true);
    const toastId = toast.loading("Renaming…", { duration: 0 }) as string;
    try {
      const name = await generateThumbnailName(picture);
      applyLayerNames(editorStore, new Map([[layer.id, name]]));
      toast.success(`Renamed to "${name}"`, { id: toastId });
    } catch {
      toast.error("Failed to rename", { id: toastId });
    } finally {
      setIsRenaming(false);
    }
  }, [editorStore]);

  const handleAutoRenameAll = useCallback(async () => {
    const names = new Map<string, string>();
    const pictures: { id: string; picture: string }[] = [];
    for (const layer of editorStore.getState().layers) {
      const plain = plainName(layer);
      const picture = pictureOf(layer);
      if (plain) {
        names.set(layer.id, plain);
      } else if (picture) {
        pictures.push({ id: layer.id, picture });
      }
    }

    const notReady = pictures.length > 0 ? await textNotReadyReason() : null;
    if (notReady || pictures.length === 0) {
      applyLayerNames(editorStore, names);
      if (notReady) {
        toast.error(notReady);
      } else {
        toast.success("All layers renamed");
      }
      return;
    }

    setIsRenaming(true);
    const toastId = toast.loading(
      `Renaming ${pictures.length} image layer(s)…`,
      { duration: 0 }
    ) as string;
    const results = await Promise.allSettled(
      pictures.map(async ({ id, picture }) => {
        names.set(id, await generateThumbnailName(picture));
      })
    );
    applyLayerNames(editorStore, names);
    if (results.some((result) => result.status === "rejected")) {
      toast.error("Failed to rename some layers", { id: toastId });
    } else {
      toast.success("All layers renamed", { id: toastId });
    }
    setIsRenaming(false);
  }, [editorStore]);

  return { handleAutoRenameActive, handleAutoRenameAll, isRenaming };
}
