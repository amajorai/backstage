import type Konva from "konva";
import { type RefObject, useEffect, useRef, useState } from "react";
import { Group, Rect, Transformer } from "react-konva";
import {
  handleStyle,
  OVERLAY,
  type StageView,
  UI_COLOR,
} from "@/components/editor/konva-canvas/stage-view";
import { type Box, MIN_LAYER_SIZE } from "@/lib/canvas-snap";
import type { ImageLayer } from "@/stores/use-editor-store";

/** Far enough to shade everything around the crop. */
const FAR = 10_000;

/** What gets cut off: above, below, left and right of the crop. */
const shades = ({ height, width, x, y }: Box): Box[] => [
  { height: FAR + y, width: FAR * 2, x: -FAR, y: -FAR },
  { height: FAR, width: FAR * 2, x: -FAR, y: y + height },
  { height, width: FAR + x, x: -FAR, y },
  { height, width: FAR, x: x + width, y },
];

const SHADE_SIDES = ["top", "bottom", "left", "right"];

const stopClick = (e: Konva.KonvaEventObject<Event>) => {
  e.cancelBubble = true;
};

/** The box to crop to, with handles; everything around it is dimmed. */
export function CropOverlay({
  cropRef,
  layer,
  view,
}: {
  cropRef: RefObject<Box | null>;
  layer: ImageLayer;
  view: StageView;
}) {
  const [box, setBox] = useState<Box>({
    height: layer.height * layer.scaleY,
    width: layer.width * layer.scaleX,
    x: layer.x,
    y: layer.y,
  });
  const rectRef = useRef<Konva.Rect>(null);
  const handlesRef = useRef<Konva.Transformer>(null);

  useEffect(() => {
    cropRef.current = box;
    return () => {
      cropRef.current = null;
    };
  }, [box, cropRef]);

  useEffect(() => {
    if (rectRef.current) {
      handlesRef.current?.nodes([rectRef.current]);
    }
  }, []);

  /** Takes the box over from Konva: a resize changes its scale. */
  const readBox = () => {
    const rect = rectRef.current;
    if (!rect) {
      return;
    }
    rect.size({
      height: rect.height() * rect.scaleY(),
      width: rect.width() * rect.scaleX(),
    });
    rect.scale({ x: 1, y: 1 });
    setBox({ ...rect.size(), ...rect.position() });
  };

  return (
    <Group name={OVERLAY}>
      {shades(box).map((shade, i) => (
        <Rect
          fill="rgba(0,0,0,0.55)"
          key={SHADE_SIDES[i]}
          listening={false}
          {...shade}
        />
      ))}
      <Rect
        draggable
        fill="transparent"
        onClick={stopClick}
        onDragMove={readBox}
        onTap={stopClick}
        onTransform={readBox}
        ref={rectRef}
        stroke={UI_COLOR}
        strokeWidth={1.5 * view.screenInv}
        {...box}
      />
      <Transformer
        {...handleStyle(view.cssZoom)}
        boundBoxFunc={(before, after) =>
          after.width < MIN_LAYER_SIZE || after.height < MIN_LAYER_SIZE
            ? before
            : after
        }
        ignoreStroke
        ref={handlesRef}
        rotateEnabled={false}
      />
    </Group>
  );
}
