import { toast } from "@yusufceng1z/ding-react";
import { updateNewLayer } from "@/components/editor/new-layer-placement";
import { loadImage } from "@/lib/load-image";
import type { Point } from "@/lib/paint-stroke";
import { parseSvgDimensions } from "@/lib/svgl";
import {
  useEditorStore,
  useEditorStoreApi,
} from "@/stores/editor-store-context";
import { hasLayerClipboard } from "@/stores/layer-clipboard";
import { useGalleryStore } from "@/stores/use-gallery-store";

const SVG_TYPE = "image/svg+xml";
const SVG_STARTS = ["<svg", "<?xml"];

/** What the clipboard holds that can become a layer. */
type Pasted = { kind: "image"; blob: Blob } | { kind: "svg"; svg: string };

/** The SVG in the item, as a picture or as its source text. */
async function svgOf(item: ClipboardItem): Promise<string | null> {
  if (item.types.includes(SVG_TYPE)) {
    return (await item.getType(SVG_TYPE)).text();
  }
  if (!item.types.includes("text/plain")) {
    return null;
  }
  const text = await (await item.getType("text/plain")).text();
  const start = text.trimStart();
  return SVG_STARTS.some((tag) => start.startsWith(tag)) ? text : null;
}

/** Null when nothing can be used, or the clipboard may not be read. */
async function readClipboard(): Promise<Pasted | null> {
  try {
    for (const item of await navigator.clipboard.read()) {
      const svg = await svgOf(item);
      if (svg) {
        return { kind: "svg", svg };
      }
      const type = item.types.find((t) => t.startsWith("image/"));
      if (type) {
        return { blob: await item.getType(type), kind: "image" };
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function pngOf(blob: Blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext("2d")?.drawImage(img, 0, 0);
    const { height, width } = canvas;
    return { dataUrl: canvas.toDataURL("image/png"), height, width };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A pasted image is a project of its own too, as a dropped one is. */
async function addToGallery(dataUrl: string) {
  try {
    await useGalleryStore.getState().addThumbnail(dataUrl, "Pasted Image");
  } catch {
    toast.error("Failed to add the pasted image to your projects");
  }
}

/** Pastes at a point, or in the middle of the canvas. */
export function useCanvasPaste(): (at?: Point) => Promise<void> {
  const store = useEditorStoreApi();
  const canvasHeight = useEditorStore((s) => s.canvasHeight);
  const canvasWidth = useEditorStore((s) => s.canvasWidth);

  return async (at) => {
    const place = (width: number, height: number) =>
      updateNewLayer(store, {
        x: at?.x ?? (canvasWidth - width) / 2,
        y: at?.y ?? (canvasHeight - height) / 2,
      });
    const pasted = await readClipboard();
    const { addImageLayer, addSvgLayer, pasteLayers } = store.getState();
    if (pasted?.kind === "svg") {
      const { height, width } = parseSvgDimensions(pasted.svg);
      addSvgLayer(pasted.svg, width, height);
      place(width, height);
    } else if (pasted) {
      try {
        const { dataUrl, height, width } = await pngOf(pasted.blob);
        addImageLayer(dataUrl, width, height);
        place(width, height);
        await addToGallery(dataUrl);
      } catch {
        toast.error("Failed to read the pasted image");
      }
    } else if (hasLayerClipboard()) {
      // Plain text or nothing outside: the layers copied in Backstage
      pasteLayers();
    }
  };
}
