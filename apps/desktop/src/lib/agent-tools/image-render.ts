// The two image tools that draw a page: the export to a file and the
// screenshot an agent looks at.

import type { Layer } from "@/stores/use-editor-store";
import type { EditorApi, ImageToolHost } from "./image-host";
import {
  layerBounds,
  SCREENSHOT_DEFAULT_EDGE,
  screenshotSize,
} from "./layer-info";
import {
  bool,
  fail,
  num,
  ok,
  okWithImage,
  str,
  strList,
  type ToolArgs,
  type ToolOutcome,
} from "./types";

const DEFAULT_JPEG_QUALITY = 0.8;
const MAX_BOXES = 60;

type RenderHandler = (args: ToolArgs) => Promise<ToolOutcome>;

export const createRenderHandlers = (
  host: ImageToolHost
): { exportCanvas: RenderHandler; screenshotCanvas: RenderHandler } => {
  const editor = (): EditorApi => host.editor();

  const pageLayers = (
    args: ToolArgs
  ): { layers: readonly Layer[]; pageIndex: number } | ToolOutcome => {
    const state = editor();
    const pageIndex = num(args, "pageIndex");
    if (pageIndex === undefined || pageIndex === state.activePageIndex) {
      return { layers: state.layers, pageIndex: state.activePageIndex };
    }
    const page = state.pages[pageIndex];
    if (!page) {
      return fail(
        `There is no page ${pageIndex}. The project has ${state.pages.length} page(s), counted from 0.`
      );
    }
    return { layers: page.layers, pageIndex };
  };

  const exportCanvas = async (args: ToolArgs): Promise<ToolOutcome> => {
    const page = pageLayers(args);
    if ("isError" in page) {
      return page;
    }
    const { canvasWidth, canvasHeight } = editor();
    const image = await host.render({
      layers: page.layers,
      canvasWidth,
      canvasHeight,
      outputWidth: canvasWidth,
      outputHeight: canvasHeight,
      format: "png",
      quality: 1,
      forExport: true,
    });
    const fileName =
      str(args, "fileName") ?? host.activeProject()?.name ?? "export";
    const written = await host.writeExport(image, fileName);
    return ok({
      path: written.path,
      bytes: written.bytes,
      width: image.width,
      height: image.height,
      mimeType: image.mimeType,
      pageIndex: page.pageIndex,
    });
  };

  const screenshotCanvas = async (args: ToolArgs): Promise<ToolOutcome> => {
    const page = pageLayers(args);
    if ("isError" in page) {
      return page;
    }
    const { canvasWidth, canvasHeight } = editor();
    const size = screenshotSize(
      canvasWidth,
      canvasHeight,
      num(args, "maxEdge") ?? SCREENSHOT_DEFAULT_EDGE
    );

    const wantedIds = strList(args, "layerIds");
    const showBounds = bool(args, "showLayerBounds") ?? false;
    const boxed = showBounds
      ? page.layers
          .filter(
            (layer) =>
              layer.visible && (!wantedIds || wantedIds.includes(layer.id))
          )
          .slice(-MAX_BOXES)
      : [];
    const labels = boxed.map((layer, index) => ({
      label: String(index + 1),
      layerId: layer.id,
      name: layer.name,
      type: layer.type,
      bounds: layerBounds(layer, page.layers),
    }));

    const image = await host.render({
      layers: page.layers,
      canvasWidth,
      canvasHeight,
      outputWidth: size.width,
      outputHeight: size.height,
      format: str(args, "format") === "png" ? "png" : "jpeg",
      quality: num(args, "quality") ?? DEFAULT_JPEG_QUALITY,
      boxes: labels.map((entry) => ({ label: entry.label, ...entry.bounds })),
    });
    return okWithImage(
      {
        canvasWidth,
        canvasHeight,
        imageWidth: image.width,
        imageHeight: image.height,
        scale: size.scale,
        pageIndex: page.pageIndex,
        ...(showBounds ? { boxes: labels } : {}),
      },
      { data: image.base64, mimeType: image.mimeType }
    );
  };

  return { exportCanvas, screenshotCanvas };
};
