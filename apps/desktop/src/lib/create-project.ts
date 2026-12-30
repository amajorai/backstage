// Makes a new, empty design with a white background and opens it.
import type { ShapeLayer } from "@/stores/use-editor-store";
import {
  type Layer as SavedLayer,
  useGalleryStore,
} from "@/stores/use-gallery-store";
import { useTabsStore } from "@/stores/use-tabs-store";
import { openDesignAsVideo, type ProjectMode } from "@/studio/studio-actions";

export async function createProject(
  width: number,
  height: number,
  name: string,
  mode: ProjectMode = "image"
): Promise<void> {
  const bgLayer: ShapeLayer = {
    id: crypto.randomUUID(),
    type: "shape",
    shapeType: "rect",
    name: "Background Layer",
    locked: true,
    visible: true,
    x: 0,
    y: 0,
    width,
    height,
    fill: "#ffffff",
    stroke: "",
    strokeWidth: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    cornerRadius: 0,
  };

  const previewDataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAA1JREFUGFdj+P///38ACfsD/QVkeKcAAAAASUVORK5CYII=";

  const id = await useGalleryStore.getState().saveProject(
    null,
    name,
    previewDataUrl,
    // The gallery's type knows image layers only; it stores every kind
    [bgLayer as unknown as SavedLayer],
    width,
    height
  );

  // A video project is a design that opens on the timeline. Without the
  // video tools yet it opens as an image; its Timeline switch works later.
  const design = { designId: id, name, width, height };
  if (
    mode === "timeline" &&
    (await openDesignAsVideo({ ...design, pages: [{ layers: [bgLayer] }] }))
  ) {
    return;
  }

  const newThumbnail = useGalleryStore
    .getState()
    .thumbnails.find((t) => t.id === id);
  if (newThumbnail) {
    useTabsStore.getState().openTab(newThumbnail);
  }
}
