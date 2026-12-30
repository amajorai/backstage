// Text layers.
import type Konva from "konva";
import { useLayoutEffect, useRef, useState } from "react";
import { Group, Rect, Text } from "react-konva";
import type { LayerRenderProps } from "@/components/editor/layer-renderers/shared";
import type { TextLayer as TextLayerType } from "@/stores/use-editor-store";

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

  // After every render: the text, its font and its width all change the size
  useLayoutEffect(() => {
    if (textRef.current && layer.backgroundColor) {
      const width = textRef.current.width();
      const height = textRef.current.height();
      setBgSize((size) =>
        size.width === width && size.height === height
          ? size
          : { width, height }
      );
    }
  });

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
  return <TextLayerComponent {...props} key={props.layer.id} />;
}
