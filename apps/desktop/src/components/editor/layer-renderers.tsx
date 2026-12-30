import type Konva from "konva";
import { useEffect, useRef, useState } from "react";
import { Ellipse, Image, Rect, RegularPolygon, Star } from "react-konva";
import {
  applyKonvaFilters,
  type LayerRenderProps,
} from "@/components/editor/layer-renderers/shared";
import { applySvgColorMap } from "@/lib/svg-color-map";
import type {
  DrawLayer as DrawLayerType,
  ShapeLayer as ShapeLayerType,
  SvgLayer as SvgLayerType,
} from "@/stores/use-editor-store";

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
  return <DrawLayerComponent {...props} key={props.layer.id} />;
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
  return <SvgLayerComponent {...props} key={props.layer.id} />;
}
