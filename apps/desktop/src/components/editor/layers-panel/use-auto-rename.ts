// Naming layers after what they show.
import { toast } from "@yusufceng1z/ding-react";
import { useCallback, useState } from "react";
import { generateThumbnailName } from "@/lib/ai-providers/rename";
import { textNotReadyReason } from "@/lib/ai-providers/text";
import { useEditorStore } from "@/stores/editor-store-context";

export function useAutoRename() {
  const { activeLayerIds, layers, updateLayer } = useEditorStore();
  const [isRenaming, setIsRenaming] = useState(false);

  const handleAutoRenameActive = useCallback(async () => {
    const activeLayer = layers.find((l) => activeLayerIds.includes(l.id));
    if (!activeLayer) {
      return;
    }

    if (activeLayer.type === "text") {
      const name = activeLayer.text.slice(0, 40).trim() || "Text Layer";
      updateLayer(activeLayer.id, { name });
      toast.success("Layer renamed");
      return;
    }
    if (activeLayer.type === "shape") {
      const name = `${activeLayer.fill} ${activeLayer.shapeType}`;
      updateLayer(activeLayer.id, { name });
      toast.success("Layer renamed");
      return;
    }
    if (
      activeLayer.type !== "image" &&
      activeLayer.type !== "draw" &&
      activeLayer.type !== "animated-image"
    ) {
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
      const dataUrl =
        activeLayer.type === "animated-image"
          ? activeLayer.frames[0]
          : activeLayer.dataUrl;
      const name = await generateThumbnailName(dataUrl);
      updateLayer(activeLayer.id, { name });
      toast.success(`Renamed to "${name}"`, { id: toastId });
    } catch {
      toast.error("Failed to rename", { id: toastId });
    } finally {
      setIsRenaming(false);
    }
  }, [layers, activeLayerIds, updateLayer]);

  const handleAutoRenameAll = useCallback(async () => {
    const imageLayers = layers.filter(
      (l) =>
        l.type === "image" || l.type === "draw" || l.type === "animated-image"
    );

    for (const layer of layers) {
      if (layer.type === "text") {
        updateLayer(layer.id, {
          name: layer.text.slice(0, 40).trim() || "Text Layer",
        });
      } else if (layer.type === "shape") {
        updateLayer(layer.id, { name: `${layer.fill} ${layer.shapeType}` });
      }
    }

    if (imageLayers.length === 0) {
      toast.success("All layers renamed");
      return;
    }

    const notReady = await textNotReadyReason();
    if (notReady) {
      toast.error(notReady);
      return;
    }

    setIsRenaming(true);
    const toastId = toast.loading(
      `Renaming ${imageLayers.length} image layer(s)…`,
      { duration: 0 }
    ) as string;
    try {
      await Promise.all(
        imageLayers.map(async (layer) => {
          const dataUrl =
            layer.type === "animated-image" ? layer.frames[0] : layer.dataUrl;
          const name = await generateThumbnailName(dataUrl);
          updateLayer(layer.id, { name });
        })
      );
      toast.success("All layers renamed", { id: toastId });
    } catch {
      toast.error("Failed to rename some layers", { id: toastId });
    } finally {
      setIsRenaming(false);
    }
  }, [layers, updateLayer]);

  return { handleAutoRenameActive, handleAutoRenameAll, isRenaming };
}
