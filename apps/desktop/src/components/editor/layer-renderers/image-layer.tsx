// Image layers, still and animated.
import type Konva from "konva";
import { useEffect, useMemo, useRef, useState } from "react";
import { Group, Image } from "react-konva";
import {
  applyKonvaFilters,
  createDomCanvas,
  type LayerRenderProps,
} from "@/components/editor/layer-renderers/shared";
import {
  canvasCompositeDensity,
  composeImageLayer,
  getImageDrawRect,
  getImageShadow,
  imageLayerNeedsComposite,
  roundedRectPath,
} from "@/lib/image-layer-composite";
import type {
  AnimatedImageLayer as AnimatedImageLayerType,
  ImageLayer as ImageLayerType,
} from "@/stores/use-editor-store";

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
  return <ImageLayerComponent {...props} key={props.layer.id} />;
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
