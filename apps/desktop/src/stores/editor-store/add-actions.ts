// Putting new layers on the page.
import {
  NEW_LAYER,
  pageLayers,
  setPageLayers,
} from "@/stores/editor-store/page-layers";
import type {
  EditorGet,
  EditorSet,
  EditorState,
  Layer,
} from "@/stores/editor-store/types";
import { defaultShapeName } from "@/stores/editor-store-helpers";

type AddActions = Pick<
  EditorState,
  | "addAnimatedImageLayer"
  | "addDrawLayer"
  | "addEmptyLayer"
  | "addImageLayer"
  | "addShapeLayer"
  | "addSvgLayer"
  | "addTextLayer"
>;

export function createAddActions(set: EditorSet, get: EditorGet): AddActions {
  /** Adds a layer on top and selects it, as one undo step. */
  const add = (label: string, layer: Layer) => {
    get().pushHistory(label);
    setPageLayers(set, get, [...pageLayers(get), layer], {
      activeLayerIds: [layer.id],
    });
  };

  return {
    addImageLayer: (dataUrl, width, height) =>
      add("Add Image", {
        ...NEW_LAYER,
        id: crypto.randomUUID(),
        type: "image",
        name: "Image",
        dataUrl,
        width,
        height,
        cornerRadius: 0,
      }),

    addAnimatedImageLayer: (frames, delays, width, height) =>
      add("Add Animation", {
        ...NEW_LAYER,
        id: crypto.randomUUID(),
        type: "animated-image",
        name: "Animated Image",
        frames,
        delays,
        currentFrame: 0,
        width,
        height,
        cornerRadius: 0,
      }),

    addTextLayer: (text) =>
      add("Add Text", {
        ...NEW_LAYER,
        id: crypto.randomUUID(),
        type: "text",
        name: text.slice(0, 20) || "Text",
        x: 100,
        y: 100,
        text,
        width: 300,
        fontSize: 48,
        fontFamily: "Inter",
        fontStyle: "normal",
        fill: "#ffffff",
        stroke: "",
        strokeWidth: 0,
        shadowColor: "rgba(0,0,0,0.5)",
        shadowBlur: 0,
        shadowOffsetX: 0,
        shadowOffsetY: 0,
      }),

    addDrawLayer: (dataUrl, width, height) =>
      add("Draw", {
        ...NEW_LAYER,
        id: crypto.randomUUID(),
        type: "draw",
        name: "Paint",
        dataUrl,
        width,
        height,
      }),

    addSvgLayer: (svgString, width, height) =>
      add("Add SVG", {
        ...NEW_LAYER,
        id: crypto.randomUUID(),
        type: "svg",
        name: "SVG",
        svgString,
        colorMap: {},
        width,
        height,
      }),

    addShapeLayer: (shapeType, options) =>
      add("Add Shape", {
        ...NEW_LAYER,
        id: crypto.randomUUID(),
        type: "shape",
        name: defaultShapeName(shapeType, options),
        x: 100,
        y: 100,
        shapeType,
        width: 200,
        height: 150,
        fill: "#3b82f6",
        stroke: "#1d4ed8",
        strokeWidth: 2,
        cornerRadius: shapeType === "rect" ? 8 : 0,
        ...(shapeType === "polygon" ? { sides: options?.sides ?? 6 } : {}),
        ...(shapeType === "star"
          ? {
              starPoints: options?.starPoints ?? 5,
              innerRadiusRatio: options?.innerRadiusRatio ?? 0.5,
            }
          : {}),
      }),

    addEmptyLayer: () => {
      const { canvasHeight, canvasWidth } = get();
      add("Add Layer", {
        ...NEW_LAYER,
        id: crypto.randomUUID(),
        type: "shape",
        name: "Layer",
        shapeType: "rect",
        width: canvasWidth,
        height: canvasHeight,
        fill: "rgba(0,0,0,0)",
        stroke: "rgba(0,0,0,0)",
        strokeWidth: 0,
        cornerRadius: 0,
      });
    },
  };
}
