import type Konva from "konva";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Ellipse,
  Group,
  Image,
  Rect,
  RegularPolygon,
  Star,
  Text,
} from "react-konva";
import {
  createAdjustmentFilter,
  hasAdjustments,
} from "@/lib/image-adjustments";
import {
  canvasCompositeDensity,
  composeImageLayer,
  getImageDrawRect,
  getImageShadow,
  imageLayerNeedsComposite,
  roundedRectPath,
} from "@/lib/image-layer-composite";
import { applySvgColorMap } from "@/lib/svg-color-map";
import type {
  AnimatedImageLayer as AnimatedImageLayerType,
  DrawLayer as DrawLayerType,
  Layer as EditorLayer,
  ImageLayer as ImageLayerType,
  LayerAdjustments,
  ShapeLayer as ShapeLayerType,
  SvgLayer as SvgLayerType,
  TextLayer as TextLayerType,
} from "@/stores/use-editor-store";

interface LayerRenderProps {
  layer: EditorLayer;
  activeTool: string;
  isActive: boolean;
  imageCache: React.MutableRefObject<Map<string, HTMLImageElement>>;
  onDragStart: (e: Konva.KonvaEventObject<DragEvent>) => void;
  onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => void;
  onDragEnd: (e: Konva.KonvaEventObject<DragEvent>, layerId: string) => void;
  onTransformStart: () => void;
  onTransform?: (e: Konva.KonvaEventObject<Event>) => void;
  onTransformEnd: (
    e: Konva.KonvaEventObject<Event>,
    layer: EditorLayer
  ) => void;
  onSelect: (layerId: string) => void;
  onDblClick?: (layerId: string) => void;
}

// Same pixel pipeline as the exporter (lib/image-adjustments.ts), so a
// filtered animated or draw layer exports as it looks (B35). Image layers are
// composited instead (lib/image-layer-composite.ts).
function applyKonvaFilters(
  node: Konva.Image,
  adj: LayerAdjustments | undefined
) {
  if (!(adj && hasAdjustments(adj))) {
    node.filters([]);
    node.clearCache();
    return;
  }
  // Cache at an explicit ratio and tell the filter, so blur and sharpen radii
  // stay in layer units on any screen
  const pixelRatio = window.devicePixelRatio || 1;
  node.filters([createAdjustmentFilter(adj, pixelRatio)]);
  node.cache({ pixelRatio });
}

const createDomCanvas = (width: number, height: number): HTMLCanvasElement => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

function ImageLayerComponent(
  props: LayerRenderProps & { layer: ImageLayerType }
) {
  const {
    layer,
    activeTool,
    isActive,
    imageCache,
    onDragStart,
    onDragMove,
    onDragEnd,
    onTransformStart,
    onTransformEnd,
  } = props;
  const nodeRef = useRef<Konva.Image>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(() => {
    const cached = imageCache.current.get(layer.dataUrl);
    return cached?.complete ? cached : null;
  });

  useEffect(() => {
    const cached = imageCache.current.get(layer.dataUrl);
    if (cached?.complete) {
      setImage(cached);
      return;
    }
    const img = cached ?? new window.Image();
    if (!cached) {
      img.crossOrigin = "anonymous";
      img.src = layer.dataUrl;
      imageCache.current.set(layer.dataUrl, img);
    }
    const onLoad = () => setImage(img);
    img.addEventListener("load", onLoad);
    return () => img.removeEventListener("load", onLoad);
  }, [layer.dataUrl, imageCache]);

  // Adjustments, rounded corners and shadow or glow: bake flip, fill mode,
  // adjustments and corners into one bitmap with the exporter's code, then
  // draw it on an Image node that carries the shadow, so the shadow follows
  // the visible pixels (a Group draws no shadow, B40) and adjustments match
  // the export (B35).
  const {
    width,
    height,
    cornerRadius,
    adjustments,
    flipHorizontal,
    flipVertical,
    fillMode,
  } = layer;
  const needsComposite = imageLayerNeedsComposite(layer);
  const composite = useMemo(() => {
    if (!(needsComposite && image && image.naturalWidth > 0)) {
      return null;
    }
    const input = {
      width,
      height,
      cornerRadius,
      adjustments,
      flipHorizontal,
      flipVertical,
      fillMode,
    };
    return composeImageLayer(
      image,
      image.naturalWidth,
      image.naturalHeight,
      input,
      canvasCompositeDensity(input, image.naturalWidth, image.naturalHeight),
      createDomCanvas
    );
  }, [
    needsComposite,
    image,
    width,
    height,
    cornerRadius,
    adjustments,
    flipHorizontal,
    flipVertical,
    fillMode,
  ]);
  const shadow = getImageShadow(layer);

  const draggable = !layer.locked && activeTool === "select" && isActive;
  const commonGroupProps = {
    id: layer.id,
    key: layer.id,
    x: layer.x,
    y: layer.y,
    rotation: layer.rotation,
    scaleX: layer.scaleX,
    scaleY: layer.scaleY,
    opacity: layer.opacity,
    draggable,
    onDragStart,
    onDragMove,
    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => onDragEnd(e, layer.id),
    onTransformStart,
    onTransformEnd: (e: Konva.KonvaEventObject<Event>) =>
      onTransformEnd(e, layer),
  };

  if (needsComposite) {
    return (
      <Group {...commonGroupProps}>
        <Image
          height={layer.height}
          image={composite ?? undefined}
          ref={nodeRef}
          shadowBlur={shadow?.blur}
          shadowColor={shadow?.color}
          shadowEnabled={shadow !== null}
          shadowOffsetX={shadow?.offsetX}
          shadowOffsetY={shadow?.offsetY}
          width={layer.width}
        />
      </Group>
    );
  }

  // Plain image: draw the bitmap directly (full resolution at any zoom).
  // Fill mode: "fill" crops, "fit" letterboxes (same rect as the exporter).
  const flipH = flipHorizontal ?? false;
  const flipV = flipVertical ?? false;
  const rect =
    image && image.naturalWidth > 0
      ? getImageDrawRect(layer, image.naturalWidth, image.naturalHeight)
      : null;
  const cropProp =
    rect && (fillMode ?? "stretch") === "fill"
      ? { x: rect.sx, y: rect.sy, width: rect.sw, height: rect.sh }
      : undefined;

  return (
    <Group {...commonGroupProps}>
      <Group
        offsetX={flipH ? layer.width : 0}
        offsetY={flipV ? layer.height : 0}
        scaleX={flipH ? -1 : 1}
        scaleY={flipV ? -1 : 1}
      >
        <Image
          crop={cropProp}
          height={rect?.dh ?? layer.height}
          image={image ?? undefined}
          ref={nodeRef}
          width={rect?.dw ?? layer.width}
          x={rect?.dx ?? 0}
          y={rect?.dy ?? 0}
        />
      </Group>
    </Group>
  );
}

export function renderImageLayer(
  props: LayerRenderProps & { layer: ImageLayerType }
) {
  return <ImageLayerComponent {...props} />;
}

function applyTextTransform(
  text: string,
  transform?: TextLayerType["textTransform"]
): string {
  if (!transform || transform === "none") {
    return text;
  }
  if (transform === "uppercase") {
    return text.toUpperCase();
  }
  if (transform === "lowercase") {
    return text.toLowerCase();
  }
  if (transform === "capitalize") {
    return text.replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return text;
}

function TextLayerComponent(
  props: LayerRenderProps & { layer: TextLayerType }
) {
  const {
    layer,
    activeTool,
    isActive,
    onDragStart,
    onDragMove,
    onDragEnd,
    onTransformStart,
    onTransform,
    onTransformEnd,
  } = props;

  const textRef = useRef<Konva.Text>(null);
  const [bgSize, setBgSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    if (textRef.current && layer.backgroundColor) {
      setBgSize({
        width: textRef.current.width(),
        height: textRef.current.height(),
      });
    }
  }, [layer.backgroundColor]);

  const displayText = applyTextTransform(layer.text, layer.textTransform);
  const padding = layer.backgroundPadding ?? 4;

  // When glow is active it overrides shadow (Konva only supports one shadow)
  const hasGlow = (layer.glowSize ?? 0) > 0 && layer.glowColor;
  const shadowColor = hasGlow
    ? (layer.glowColor ?? layer.shadowColor)
    : layer.shadowColor;
  const shadowBlur = hasGlow ? (layer.glowSize ?? 0) : layer.shadowBlur;
  const shadowOffsetX = hasGlow ? 0 : layer.shadowOffsetX;
  const shadowOffsetY = hasGlow ? 0 : layer.shadowOffsetY;

  const textNode = (
    <Text
      align={layer.align ?? "left"}
      draggable={!layer.locked && activeTool === "select" && isActive}
      fill={layer.fill}
      fontFamily={layer.fontFamily}
      fontSize={layer.fontSize}
      fontStyle={layer.fontStyle}
      id={layer.id}
      key={layer.id}
      letterSpacing={layer.letterSpacing ?? 0}
      lineHeight={layer.lineHeight ?? 1}
      onDblClick={() => props.onDblClick?.(layer.id)}
      onDragEnd={(e) => onDragEnd(e, layer.id)}
      onDragMove={onDragMove}
      onDragStart={onDragStart}
      onTransform={onTransform}
      onTransformEnd={(e) => onTransformEnd(e, layer)}
      onTransformStart={onTransformStart}
      opacity={layer.opacity}
      ref={textRef}
      rotation={layer.rotation}
      shadowBlur={shadowBlur}
      shadowColor={shadowColor}
      shadowOffsetX={shadowOffsetX}
      shadowOffsetY={shadowOffsetY}
      stroke={layer.stroke}
      strokeWidth={layer.strokeWidth}
      text={displayText}
      textDecoration={layer.textDecoration ?? ""}
      width={layer.width ?? 300}
      wrap="word"
      x={layer.x}
      y={layer.y}
    />
  );

  const hasBackground =
    !!layer.backgroundColor && layer.backgroundColor.trim() !== "";
  if (!hasBackground || bgSize.width === 0) {
    return textNode;
  }

  return (
    <Group
      draggable={!layer.locked && activeTool === "select" && isActive}
      id={layer.id}
      key={layer.id}
      onDragEnd={(e) => onDragEnd(e, layer.id)}
      onDragMove={onDragMove}
      onDragStart={onDragStart}
      onTransform={onTransform}
      onTransformEnd={(e) => onTransformEnd(e, layer)}
      onTransformStart={onTransformStart}
      opacity={layer.opacity}
      rotation={layer.rotation}
      x={layer.x}
      y={layer.y}
    >
      <Rect
        cornerRadius={layer.backgroundCornerRadius ?? 0}
        fill={layer.backgroundColor}
        height={bgSize.height + padding * 2}
        width={bgSize.width + padding * 2}
        x={-padding}
        y={-padding}
      />
      <Text
        align={layer.align ?? "left"}
        fill={layer.fill}
        fontFamily={layer.fontFamily}
        fontSize={layer.fontSize}
        fontStyle={layer.fontStyle}
        letterSpacing={layer.letterSpacing ?? 0}
        lineHeight={layer.lineHeight ?? 1}
        onDblClick={() => props.onDblClick?.(layer.id)}
        ref={textRef}
        shadowBlur={shadowBlur}
        shadowColor={shadowColor}
        shadowOffsetX={shadowOffsetX}
        shadowOffsetY={shadowOffsetY}
        stroke={layer.stroke}
        strokeWidth={layer.strokeWidth}
        text={displayText}
        textDecoration={layer.textDecoration ?? ""}
        width={layer.width ?? 300}
        wrap="word"
      />
    </Group>
  );
}

export function renderTextLayer(
  props: LayerRenderProps & { layer: TextLayerType }
) {
  return <TextLayerComponent {...props} />;
}

export function renderShapeLayer(
  props: LayerRenderProps & { layer: ShapeLayerType }
) {
  const {
    layer,
    activeTool,
    isActive: _isActive,
    onDragStart,
    onDragMove,
    onDragEnd,
    onTransformStart,
    onTransformEnd,
    onSelect: _onSelect,
  } = props;

  const commonProps = {
    id: layer.id,
    x: layer.x,
    y: layer.y,
    rotation: layer.rotation,
    opacity: layer.opacity,
    draggable: !layer.locked && activeTool === "select",
    onDragStart,
    onDragMove,
    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => onDragEnd(e, layer.id),
    onTransformStart,
    onTransformEnd: (e: Konva.KonvaEventObject<Event>) =>
      onTransformEnd(e, layer),
  };

  if (layer.shapeType === "ellipse") {
    return (
      <Ellipse
        key={layer.id}
        {...commonProps}
        fill={layer.fill}
        radiusX={layer.width / 2}
        radiusY={layer.height / 2}
        scaleX={layer.scaleX}
        scaleY={layer.scaleY}
        stroke={layer.stroke}
        strokeWidth={layer.strokeWidth}
      />
    );
  }

  if (layer.shapeType === "polygon") {
    const radius = Math.min(layer.width, layer.height) / 2;
    return (
      <RegularPolygon
        key={layer.id}
        {...commonProps}
        fill={layer.fill}
        radius={radius}
        scaleX={layer.scaleX}
        scaleY={layer.scaleY}
        sides={layer.sides ?? 6}
        stroke={layer.stroke}
        strokeWidth={layer.strokeWidth}
      />
    );
  }

  if (layer.shapeType === "star") {
    const outerRadius = Math.min(layer.width, layer.height) / 2;
    const innerRadius = outerRadius * (layer.innerRadiusRatio ?? 0.5);
    return (
      <Star
        key={layer.id}
        {...commonProps}
        fill={layer.fill}
        innerRadius={innerRadius}
        numPoints={layer.starPoints ?? 5}
        outerRadius={outerRadius}
        scaleX={layer.scaleX}
        scaleY={layer.scaleY}
        stroke={layer.stroke}
        strokeWidth={layer.strokeWidth}
      />
    );
  }

  return (
    <Rect
      key={layer.id}
      {...commonProps}
      cornerRadius={layer.cornerRadius}
      fill={layer.fill}
      height={layer.height}
      scaleX={layer.scaleX}
      scaleY={layer.scaleY}
      stroke={layer.stroke}
      strokeWidth={layer.strokeWidth}
      width={layer.width}
    />
  );
}

// Animated Image Layer Component for frame-by-frame animation
function AnimatedImageLayerComponent({
  layer,
  activeTool,
  isActive,
  imageCache,
  onDragStart,
  onDragMove,
  onDragEnd,
  onTransformStart,
  onTransformEnd,
  onSelect: _onSelect,
}: LayerRenderProps & { layer: AnimatedImageLayerType }) {
  const [currentFrameIndex, setCurrentFrameIndex] = useState(0);
  const animationRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(0);
  const nodeRef = useRef<Konva.Image>(null);

  // Preload all frames into cache
  useEffect(() => {
    for (const frameUrl of layer.frames) {
      const cached = imageCache.current.get(frameUrl);
      if (!cached?.crossOrigin) {
        const img = new window.Image();
        img.crossOrigin = "anonymous";
        img.src = frameUrl;
        imageCache.current.set(frameUrl, img);
      }
    }
  }, [layer.frames, imageCache]);

  // Animation loop
  useEffect(() => {
    if (layer.frames.length <= 1 || !layer.visible) {
      return;
    }

    const animate = (timestamp: number) => {
      if (!lastFrameTimeRef.current) {
        lastFrameTimeRef.current = timestamp;
      }

      const elapsed = timestamp - lastFrameTimeRef.current;
      const currentDelay = layer.delays[currentFrameIndex] || 100;

      if (elapsed >= currentDelay) {
        setCurrentFrameIndex((prev) => (prev + 1) % layer.frames.length);
        lastFrameTimeRef.current = timestamp;
      }

      animationRef.current = requestAnimationFrame(animate);
    };

    animationRef.current = requestAnimationFrame(animate);

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [layer.frames.length, layer.delays, layer.visible, currentFrameIndex]);

  useEffect(() => {
    const node = nodeRef.current;
    if (!node) {
      return;
    }
    applyKonvaFilters(node, layer.adjustments);
  }, [layer.adjustments]);

  const currentFrameUrl = layer.frames[currentFrameIndex];
  const image = imageCache.current.get(currentFrameUrl);

  // If image not loaded yet, try to get it
  if (!image?.crossOrigin) {
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.src = currentFrameUrl;
    imageCache.current.set(currentFrameUrl, img);
  }

  const hasCornerRadius =
    (typeof layer.cornerRadius === "number" && layer.cornerRadius > 0) ||
    (Array.isArray(layer.cornerRadius) &&
      layer.cornerRadius.some((r: number) => r > 0));

  if (!hasCornerRadius) {
    return (
      <Image
        draggable={!layer.locked && activeTool === "select" && isActive}
        height={layer.height}
        id={layer.id}
        image={image}
        key={layer.id}
        onDragEnd={(e) => onDragEnd(e, layer.id)}
        onDragMove={onDragMove}
        onDragStart={onDragStart}
        onTransformEnd={(e) => onTransformEnd(e, layer)}
        onTransformStart={onTransformStart}
        opacity={layer.opacity}
        ref={nodeRef}
        rotation={layer.rotation}
        scaleX={layer.scaleX}
        scaleY={layer.scaleY}
        width={layer.width}
        x={layer.x}
        y={layer.y}
      />
    );
  }

  return (
    <Group
      clipFunc={(ctx) => {
        roundedRectPath(ctx, layer.width, layer.height, layer.cornerRadius);
      }}
      draggable={!layer.locked && activeTool === "select" && isActive}
      id={layer.id}
      key={layer.id}
      onDragEnd={(e) => onDragEnd(e, layer.id)}
      onDragMove={onDragMove}
      onDragStart={onDragStart}
      onTransformEnd={(e) => onTransformEnd(e, layer)}
      onTransformStart={onTransformStart}
      opacity={layer.opacity}
      rotation={layer.rotation}
      scaleX={layer.scaleX}
      scaleY={layer.scaleY}
      x={layer.x}
      y={layer.y}
    >
      <Image
        height={layer.height}
        image={image}
        ref={nodeRef}
        width={layer.width}
      />
    </Group>
  );
}

export function renderAnimatedImageLayer(
  props: LayerRenderProps & { layer: AnimatedImageLayerType }
) {
  return <AnimatedImageLayerComponent {...props} key={props.layer.id} />;
}

function DrawLayerComponent(
  props: LayerRenderProps & { layer: DrawLayerType }
) {
  const {
    layer,
    activeTool,
    isActive,
    imageCache,
    onDragStart,
    onDragMove,
    onDragEnd,
    onTransformStart,
    onTransformEnd,
  } = props;
  const nodeRef = useRef<Konva.Image>(null);

  useEffect(() => {
    const node = nodeRef.current;
    if (!node) {
      return;
    }
    applyKonvaFilters(node, layer.adjustments);
  }, [layer.adjustments]);

  let image = imageCache.current.get(layer.dataUrl);
  if (!image?.crossOrigin) {
    image = new window.Image();
    image.crossOrigin = "anonymous";
    // Data URLs decode asynchronously: redraw once loaded, or the paint
    // layer stays blank until something else redraws (B45)
    image.onload = () => {
      nodeRef.current?.getLayer()?.batchDraw();
    };
    image.src = layer.dataUrl;
    imageCache.current.set(layer.dataUrl, image);
  }

  return (
    <Image
      draggable={!layer.locked && activeTool === "select" && isActive}
      height={layer.height}
      id={layer.id}
      image={image}
      key={layer.id}
      onDragEnd={(e) => onDragEnd(e, layer.id)}
      onDragMove={onDragMove}
      onDragStart={onDragStart}
      onTransformEnd={(e) => onTransformEnd(e, layer)}
      onTransformStart={onTransformStart}
      opacity={layer.opacity}
      ref={nodeRef}
      rotation={layer.rotation}
      scaleX={layer.scaleX}
      scaleY={layer.scaleY}
      width={layer.width}
      x={layer.x}
      y={layer.y}
    />
  );
}

export function renderDrawLayer(
  props: LayerRenderProps & { layer: DrawLayerType }
) {
  return <DrawLayerComponent {...props} />;
}

// ---- SVG Layer ----

function svgToDataUrl(svgString: string): string {
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svgString)))}`;
}

function SvgLayerComponent(props: LayerRenderProps & { layer: SvgLayerType }) {
  const {
    layer,
    activeTool,
    isActive,
    imageCache,
    onDragStart,
    onDragMove,
    onDragEnd,
    onTransformStart,
    onTransformEnd,
  } = props;

  const nodeRef = useRef<Konva.Image>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);

  const cacheKey = `svg:${layer.id}:${JSON.stringify(layer.colorMap)}`;

  useEffect(() => {
    const cached = imageCache.current.get(cacheKey);
    if (cached) {
      setImage(cached);
      return;
    }
    const modified = applySvgColorMap(layer.svgString, layer.colorMap);
    const dataUrl = svgToDataUrl(modified);
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      imageCache.current.set(cacheKey, img);
      setImage(img);
    };
    img.src = dataUrl;
  }, [cacheKey, layer.svgString, layer.colorMap, imageCache]);

  // Always render the node so Konva registers #id for the Transformer,
  // even while the image is still loading. image={undefined} renders nothing visible.
  return (
    <Image
      draggable={!layer.locked && activeTool === "select" && isActive}
      height={layer.height}
      id={layer.id}
      image={image ?? undefined}
      key={layer.id}
      onDragEnd={(e) => onDragEnd(e, layer.id)}
      onDragMove={onDragMove}
      onDragStart={onDragStart}
      onTransformEnd={(e) => onTransformEnd(e, layer)}
      onTransformStart={onTransformStart}
      opacity={layer.opacity}
      ref={nodeRef}
      rotation={layer.rotation}
      scaleX={layer.scaleX}
      scaleY={layer.scaleY}
      width={layer.width}
      x={layer.x}
      y={layer.y}
    />
  );
}

export function renderSvgLayer(
  props: LayerRenderProps & { layer: SvgLayerType }
) {
  return <SvgLayerComponent {...props} />;
}
