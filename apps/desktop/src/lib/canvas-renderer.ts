import { applySvgColorMap } from "@/components/editor/svg-properties";
import { getLayerBitmapMapping } from "@/lib/image-layer-mapping";
import { regularPolygonPoints, starShapePoints } from "@/lib/layer-geometry";
import type { Layer, LayerAdjustments } from "@/stores/use-editor-store";

function wordWrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number | undefined
): string[] {
  const paragraphs = text.split("\n");
  if (!maxWidth) return paragraphs;
  const result: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph === "") {
      result.push("");
      continue;
    }
    const words = paragraph.split(" ");
    let current = "";
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        result.push(current);
        current = word;
      } else {
        current = test;
      }
      // Only a lone word can overflow here: break it by characters, as
      // Konva's wrap "word" does when no space fits (B34)
      while (current.length > 1 && ctx.measureText(current).width > maxWidth) {
        let cut = current.length - 1;
        while (
          cut > 1 &&
          ctx.measureText(current.slice(0, cut)).width > maxWidth
        ) {
          cut--;
        }
        result.push(current.slice(0, cut));
        current = current.slice(cut);
      }
    }
    result.push(current);
  }
  return result;
}

function buildCSSFilter(adj: LayerAdjustments): string {
  const parts: string[] = [];
  if (adj.brightness !== 0)
    parts.push(`brightness(${1 + adj.brightness / 100})`);
  if (adj.contrast !== 0) parts.push(`contrast(${100 + adj.contrast}%)`);
  if (adj.hue !== 0) parts.push(`hue-rotate(${adj.hue}deg)`);
  if (adj.saturation !== 0)
    parts.push(`saturate(${Math.max(0, 1 + adj.saturation / 100)})`);
  if (adj.blur > 0) parts.push(`blur(${adj.blur}px)`);
  if (adj.invert) parts.push("invert(1)");
  if (adj.sepia) parts.push("sepia(1)");
  if (adj.grayscale) parts.push("grayscale(1)");
  return parts.join(" ");
}

function applyConvolutionSharpen(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  amount: number
): void {
  if (amount <= 0 || w < 3 || h < 3) return;
  const imageData = ctx.getImageData(x, y, w, h);
  const src = new Uint8ClampedArray(imageData.data);
  const dst = imageData.data;
  const k = amount * 1.5;
  const kernel = [0, -k, 0, -k, 1 + 4 * k, -k, 0, -k, 0];

  for (let row = 1; row < h - 1; row++) {
    for (let col = 1; col < w - 1; col++) {
      const idx = (row * w + col) * 4;
      for (let c = 0; c < 3; c++) {
        let val = 0;
        for (let ky = -1; ky <= 1; ky++) {
          for (let kx = -1; kx <= 1; kx++) {
            val +=
              src[((row + ky) * w + (col + kx)) * 4 + c] *
              kernel[(ky + 1) * 3 + (kx + 1)];
          }
        }
        dst[idx + c] = Math.max(0, Math.min(255, Math.round(val)));
      }
    }
  }
  ctx.putImageData(imageData, x, y);
}

export async function renderLayersToCanvas(
  layers: Layer[],
  width: number,
  height: number,
  canvas: HTMLCanvasElement
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Clear canvas
  ctx.clearRect(0, 0, width, height);

  // Children of hidden groups are hidden on canvas (KonvaCanvas renderLayer),
  // so skip them here too (B36)
  const hiddenGroupIds = new Set(
    layers.filter((l) => l.type === "group" && !l.visible).map((l) => l.id)
  );

  for (const layer of layers) {
    if (!layer.visible) continue;
    if (layer.groupId && hiddenGroupIds.has(layer.groupId)) continue;

    ctx.save();

    // Apply common transforms
    ctx.translate(layer.x, layer.y);
    ctx.rotate((layer.rotation * Math.PI) / 180);
    ctx.scale(layer.scaleX || 1, layer.scaleY || 1);
    ctx.globalAlpha = layer.opacity;

    if (layer.type === "shape") {
      ctx.fillStyle = layer.fill;
      if (layer.shapeType === "rect") {
        // One path for fill and stroke so a rounded rect gets a rounded
        // border; no stroke for an empty colour, like Konva (B33)
        ctx.beginPath();
        if (layer.cornerRadius) {
          ctx.roundRect(0, 0, layer.width, layer.height, layer.cornerRadius);
        } else {
          ctx.rect(0, 0, layer.width, layer.height);
        }
        ctx.fill();
        if (layer.strokeWidth > 0 && layer.stroke) {
          ctx.strokeStyle = layer.stroke;
          ctx.lineWidth = layer.strokeWidth;
          ctx.stroke();
        }
      } else if (layer.shapeType === "ellipse") {
        // Konva's Ellipse is centred on the layer's x/y (layer-renderers.tsx
        // passes x/y with radiusX = width / 2), so draw around (0, 0) (B30).
        ctx.beginPath();
        ctx.ellipse(0, 0, layer.width / 2, layer.height / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        if (layer.strokeWidth > 0 && layer.stroke) {
          ctx.strokeStyle = layer.stroke;
          ctx.lineWidth = layer.strokeWidth;
          ctx.stroke();
        }
      } else if (layer.shapeType === "polygon" || layer.shapeType === "star") {
        // Same geometry as Konva RegularPolygon / Star in layer-renderers.tsx:
        // centred on x/y, radius = min(width, height) / 2 (B29, B30).
        const outerRadius = Math.min(layer.width, layer.height) / 2;
        const points =
          layer.shapeType === "polygon"
            ? regularPolygonPoints(outerRadius, layer.sides ?? 6)
            : starShapePoints(
                outerRadius,
                outerRadius * (layer.innerRadiusRatio ?? 0.5),
                layer.starPoints ?? 5
              );
        if (points.length >= 3) {
          ctx.beginPath();
          ctx.moveTo(points[0].x, points[0].y);
          for (const p of points.slice(1)) {
            ctx.lineTo(p.x, p.y);
          }
          ctx.closePath();
          ctx.fill();
          if (layer.strokeWidth > 0 && layer.stroke) {
            ctx.strokeStyle = layer.stroke;
            ctx.lineWidth = layer.strokeWidth;
            ctx.stroke();
          }
        }
      }
    } else if (
      layer.type === "image" ||
      layer.type === "draw" ||
      layer.type === "animated-image"
    ) {
      const imageLayer = layer.type === "image" ? layer : null;
      const img = new Image();
      // For animated images, use the current frame or the first frame
      if (layer.type === "animated-image") {
        const frameIndex = layer.currentFrame ?? 0;
        img.src = layer.frames[frameIndex];
      } else {
        img.src = layer.dataUrl;
      }

      await new Promise((resolve) => {
        img.onload = () => {
          const adj = (layer as { adjustments?: LayerAdjustments }).adjustments;
          const filterStr = adj ? buildCSSFilter(adj) : "";
          const needsSharpen = (adj?.sharpen ?? 0) > 0;

          let source: HTMLImageElement | HTMLCanvasElement = img;
          if (needsSharpen) {
            const offscreen = document.createElement("canvas");
            offscreen.width = layer.width;
            offscreen.height = layer.height;
            const offCtx = offscreen.getContext("2d");
            if (offCtx) {
              offCtx.drawImage(img, 0, 0, layer.width, layer.height);
              applyConvolutionSharpen(
                offCtx,
                0,
                0,
                layer.width,
                layer.height,
                adj?.sharpen ?? 0
              );
              source = offscreen;
            }
          }

          // Flip like ImageLayerComponent's inner group (scale -1 with offset
          // = size); the clip below is then in flipped space too, as on
          // canvas. The layer's ctx.save/restore undoes it (B32).
          if (
            imageLayer &&
            (imageLayer.flipHorizontal || imageLayer.flipVertical)
          ) {
            ctx.translate(
              imageLayer.flipHorizontal ? layer.width : 0,
              imageLayer.flipVertical ? layer.height : 0
            );
            ctx.scale(
              imageLayer.flipHorizontal ? -1 : 1,
              imageLayer.flipVertical ? -1 : 1
            );
          }

          // Fill mode like ImageLayerComponent: "fill" crops the bitmap to
          // the box aspect, "fit" letterboxes it; "stretch" fills the box (B32)
          const drawSource = (): void => {
            const mode = imageLayer?.fillMode ?? "stretch";
            const nw = img.naturalWidth;
            const nh = img.naturalHeight;
            if (!imageLayer || mode === "stretch" || !(nw > 0 && nh > 0)) {
              ctx.drawImage(source, 0, 0, layer.width, layer.height);
              return;
            }
            const m = getLayerBitmapMapping(imageLayer, nw, nh);
            if (mode === "fill") {
              // source may be the sharpened offscreen canvas at another size
              const fx = source.width / nw;
              const fy = source.height / nh;
              ctx.drawImage(
                source,
                m.originX * fx,
                m.originY * fy,
                layer.width * m.kx * fx,
                layer.height * m.ky * fy,
                0,
                0,
                layer.width,
                layer.height
              );
              return;
            }
            ctx.drawImage(
              source,
              -m.originX / m.kx,
              -m.originY / m.ky,
              nw / m.kx,
              nh / m.ky
            );
          };

          if (filterStr) ctx.filter = filterStr;
          const cornerRadius = "cornerRadius" in layer ? layer.cornerRadius : 0;
          if (cornerRadius) {
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(0, 0, layer.width, layer.height, cornerRadius);
            ctx.clip();
            drawSource();
            ctx.restore();
          } else {
            drawSource();
          }
          if (filterStr) ctx.filter = "none";
          resolve(null);
        };
        img.onerror = () => resolve(null);
      });
    } else if (layer.type === "svg") {
      const modified = applySvgColorMap(layer.svgString, layer.colorMap);
      const dataUrl = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(modified)))}`;
      const img = new Image();
      await new Promise((resolve) => {
        img.onload = () => {
          ctx.drawImage(img, 0, 0, layer.width, layer.height);
          resolve(null);
        };
        img.onerror = () => resolve(null);
        img.src = dataUrl;
      });
    } else if (layer.type === "text") {
      const fontStyle = layer.fontStyle || "normal";
      ctx.font = `${fontStyle} ${layer.fontSize}px ${layer.fontFamily || "Inter, sans-serif"}`;
      // Konva 10 sets each line on an alphabetic baseline placed from the
      // font's ascent and descent; "top" drew text a few px higher than the
      // canvas.
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = (layer.align as CanvasTextAlign) || "left";

      // Apply letter spacing if supported
      if ("letterSpacing" in ctx) {
        (
          ctx as CanvasRenderingContext2D & { letterSpacing: string }
        ).letterSpacing = `${layer.letterSpacing ?? 0}px`;
      }

      // Apply text transform
      let displayText = layer.text;
      const tt = layer.textTransform;
      if (tt === "uppercase") displayText = displayText.toUpperCase();
      else if (tt === "lowercase") displayText = displayText.toLowerCase();
      else if (tt === "capitalize")
        displayText = displayText.replace(/\b\w/g, (c) => c.toUpperCase());

      // Glow overrides shadow
      const hasGlow = (layer.glowSize ?? 0) > 0 && layer.glowColor;
      // A hard shadow (offset, blur 0) shows on canvas, so export it too (B34)
      const hasTextShadow =
        layer.shadowBlur > 0 ||
        (layer.shadowOffsetX ?? 0) !== 0 ||
        (layer.shadowOffsetY ?? 0) !== 0;
      if (hasGlow) {
        ctx.shadowColor = layer.glowColor ?? "transparent";
        ctx.shadowBlur = layer.glowSize ?? 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
      } else if (hasTextShadow) {
        ctx.shadowColor = layer.shadowColor;
        ctx.shadowBlur = layer.shadowBlur;
        ctx.shadowOffsetX = layer.shadowOffsetX;
        ctx.shadowOffsetY = layer.shadowOffsetY;
      }

      const lineH = layer.lineHeight ?? 1;
      const lines = wordWrapLines(ctx, displayText, layer.width);
      const lineHeightPx = layer.fontSize * lineH;
      const mMetrics = ctx.measureText("M");
      const ascent =
        mMetrics.fontBoundingBoxAscent ?? mMetrics.actualBoundingBoxAscent;
      const descent =
        mMetrics.fontBoundingBoxDescent ?? mMetrics.actualBoundingBoxDescent;
      const baselineOffset = (ascent - descent) / 2 + lineHeightPx / 2;
      const decorationOffset = Math.round(layer.fontSize / 4);

      // With ctx.textAlign "center"/"right" the x passed to fillText is the
      // centre/right edge, so anchor it inside the text box like Konva does
      // (box width = layer.width ?? 300, as in layer-renderers.tsx) (B31).
      const textBoxWidth = layer.width ?? 300;
      let anchorX = 0;
      if (layer.align === "center") anchorX = textBoxWidth / 2;
      else if (layer.align === "right") anchorX = textBoxWidth;

      // Background
      if (
        layer.backgroundColor &&
        layer.backgroundColor !== "#00000000" &&
        !layer.backgroundColor.match(/,\s*0\)$/)
      ) {
        const pad = layer.backgroundPadding ?? 4;
        // Konva sizes the background to the Text node's box width
        // (layer-renderers.tsx bgSize.width), not the longest line (B34).
        const maxWidth = textBoxWidth;
        const totalHeight = lines.length * lineHeightPx;
        ctx.save();
        ctx.shadowColor = "transparent";
        ctx.shadowBlur = 0;
        ctx.fillStyle = layer.backgroundColor;
        const bgRadius = layer.backgroundCornerRadius ?? 0;
        if (bgRadius > 0) {
          ctx.beginPath();
          ctx.roundRect(
            -pad,
            -pad,
            maxWidth + pad * 2,
            totalHeight + pad * 2,
            bgRadius
          );
          ctx.fill();
        } else {
          ctx.fillRect(-pad, -pad, maxWidth + pad * 2, totalHeight + pad * 2);
        }
        ctx.restore();
        // Re-apply shadow after background
        if (hasGlow) {
          ctx.shadowColor = layer.glowColor ?? "transparent";
          ctx.shadowBlur = layer.glowSize ?? 0;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
        } else if (hasTextShadow) {
          ctx.shadowColor = layer.shadowColor;
          ctx.shadowBlur = layer.shadowBlur;
          ctx.shadowOffsetX = layer.shadowOffsetX;
          ctx.shadowOffsetY = layer.shadowOffsetY;
        }
      }

      ctx.fillStyle = layer.fill;
      for (let i = 0; i < lines.length; i++) {
        const y = i * lineHeightPx + baselineOffset;
        ctx.fillText(lines[i], anchorX, y);

        // Underline / strikethrough, placed and shadowed as Konva draws them
        if (layer.textDecoration) {
          const metrics = ctx.measureText(lines[i]);
          const tw = metrics.width;
          // Left edge of this line's glyphs for the current alignment
          let lineStartX = 0;
          if (layer.align === "center") lineStartX = anchorX - tw / 2;
          else if (layer.align === "right") lineStartX = anchorX - tw;
          ctx.save();
          ctx.strokeStyle = layer.fill;
          ctx.lineWidth = layer.fontSize / 15;
          if (layer.textDecoration.includes("underline")) {
            const uy = y + decorationOffset;
            ctx.beginPath();
            ctx.moveTo(lineStartX, uy);
            ctx.lineTo(lineStartX + Math.round(tw), uy);
            ctx.stroke();
          }
          if (layer.textDecoration.includes("line-through")) {
            const sy = y - decorationOffset;
            ctx.beginPath();
            ctx.moveTo(lineStartX, sy);
            ctx.lineTo(lineStartX + Math.round(tw), sy);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      if (layer.strokeWidth > 0) {
        ctx.strokeStyle = layer.stroke;
        ctx.lineWidth = layer.strokeWidth;
        for (let i = 0; i < lines.length; i++) {
          ctx.strokeText(lines[i], anchorX, i * lineHeightPx + baselineOffset);
        }
      }
    }

    ctx.restore();
  }
}
