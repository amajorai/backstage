// Puts the slides of the carousel generator on the canvas.
import { updateNewLayer } from "@/components/editor/new-layer-placement";
import {
  type CanvasContext,
  type CarouselGeneratorConfig,
  type CarouselSlideKonva,
  generateCarouselKonvaFull,
  generateCarouselKonvaTemplate,
  type KonvaLayerSpec,
} from "@/lib/ai-providers/carousel";
import {
  getLoadedIconResolver,
  loadIconResolver,
} from "@/lib/icon-resolver-lazy";
import type { EditorStore } from "@/stores/use-editor-store";

/** What the generator is told about the open page. */
export function canvasContext(store: EditorStore): CanvasContext {
  const { activePageIndex, canvasHeight, canvasWidth, pages } =
    store.getState();
  return {
    width: canvasWidth,
    height: canvasHeight,
    layers: (pages[activePageIndex]?.layers ?? []).map((l) => ({
      name: l.name || "Layer",
      type: l.type,
      x: l.x,
      y: l.y,
      width: "width" in l ? l.width : undefined,
      height: "height" in l ? l.height : undefined,
    })),
  };
}

function addText(store: EditorStore, text: string, spec: KonvaLayerSpec) {
  const {
    fill = "#1f2937",
    fontFamily = "Inter",
    fontSize = 32,
    fontStyle = "normal",
    x = 50,
    y = 50,
  } = spec;
  store.getState().addTextLayer(text);
  updateNewLayer(store, {
    name: spec.name || "Text",
    x,
    y,
    fontSize,
    fontFamily,
    fontStyle,
    fill,
  });
}

function addShape(store: EditorStore, spec: KonvaLayerSpec) {
  const {
    cornerRadius = 0,
    fill = "#3b82f6",
    height = 200,
    shapeType = "rect",
    stroke = "",
    strokeWidth = 0,
    width = 200,
    x = 0,
    y = 0,
  } = spec;
  store.getState().addShapeLayer(shapeType);
  updateNewLayer(store, {
    name: spec.name || "Shape",
    x,
    y,
    width,
    height,
    fill,
    stroke,
    strokeWidth,
    cornerRadius,
  });
}

function addPicture(
  store: EditorStore,
  url: string | undefined,
  name: string,
  spec: KonvaLayerSpec
) {
  if (url) {
    store.getState().addImageLayer(url, spec.width || 64, spec.height || 64);
    updateNewLayer(store, {
      name: spec.name || name,
      x: spec.x ?? 0,
      y: spec.y ?? 0,
    });
  }
}

function addLayer(store: EditorStore, spec: KonvaLayerSpec): void {
  const icons = getLoadedIconResolver();
  if (spec.type === "text" && spec.text) {
    addText(store, spec.text, spec);
  } else if (spec.type === "shape") {
    addShape(store, spec);
  } else if (spec.type === "icon" && spec.iconKeyword) {
    const icon = icons?.resolveIconToDataUrl(
      spec.iconKeyword,
      spec.iconSize || 64,
      spec.iconColor || spec.fill || "#000000"
    );
    addPicture(store, icon?.dataUrl, `Icon: ${spec.iconKeyword}`, spec);
  } else if (spec.type === "emoji" && spec.emojiKeyword) {
    const emoji = icons?.resolveFormattedEmoji(spec.emojiKeyword);
    addPicture(store, emoji?.url, `Emoji: ${spec.emojiKeyword}`, spec);
  }
}

/** Every slide is a page of its own; an empty first page is used up first. */
function addSlidesAsPages(store: EditorStore, slides: CarouselSlideKonva[]) {
  const { pages } = store.getState();
  const [{ layers }] = pages;
  const isEmpty =
    pages.length === 1 &&
    (layers.length === 0 ||
      (layers.length === 1 && layers[0].name === "Background Layer"));
  for (const [i, slide] of slides.entries()) {
    if (i > 0 || !isEmpty) {
      store.getState().addPage();
    }
    for (const spec of slide.layers) {
      addLayer(store, spec);
    }
  }
}

/** Every slide is a copy of the open page with other texts. */
function addSlidesFromPage(store: EditorStore, slides: CarouselSlideKonva[]) {
  const { activePageIndex: templateIndex } = store.getState();
  for (const [i, slide] of slides.entries()) {
    if (i > 0) {
      store.getState().duplicatePage(templateIndex);
    }
    const { activePageIndex, pages, updateLayer } = store.getState();
    for (const { fill, name, text } of slide.layers) {
      const target = pages[activePageIndex].layers.find((l) => l.name === name);
      if (target && text) {
        updateLayer(target.id, { text, ...(fill && { fill }) });
      }
    }
  }
}

/** Returns how many slides were made. */
export async function generateCarousel(
  store: EditorStore,
  config: CarouselGeneratorConfig
): Promise<number> {
  const context = canvasContext(store);
  const isFull = config.mode === "full";
  const slides = isFull
    ? await generateCarouselKonvaFull(config, context.width, context.height)
    : await generateCarouselKonvaTemplate(config, context, config.count);
  // Icons and emojis are looked up while the slides are added
  await loadIconResolver();
  if (isFull) {
    addSlidesAsPages(store, slides);
  } else {
    addSlidesFromPage(store, slides);
  }
  store.getState().setActivePage(0);
  return slides.length;
}
