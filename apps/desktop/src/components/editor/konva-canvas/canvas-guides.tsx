// The lines over the canvas: the grid, the guides of the user, and what a
// moved layer lines up with.
import { Group, Line } from "react-konva";
import {
  OVERLAY,
  type StageRefs,
  type StageView,
  setCursor,
  UI_COLOR,
} from "@/components/editor/konva-canvas/stage-view";
import type { SnapGuideLine, SnapGuides } from "@/lib/canvas-snap";
import {
  useEditorStore,
  useEditorStoreApi,
} from "@/stores/editor-store-context";

const GRID_STEP = 50;
const GRID_COLOR = "rgba(255,255,255,0.08)";
const SNAP_COLOR = "#ff2d6f";
/** A guide dragged this far off the canvas goes away. */
const REMOVE_DISTANCE = 20;

/** `h` runs from left to right, `v` from top to bottom. */
type GuideType = "h" | "v";

const gridLines = (size: number): number[] =>
  Array.from(
    { length: Math.max(0, Math.ceil(size / GRID_STEP) - 1) },
    (_, i) => (i + 1) * GRID_STEP
  );

export function CanvasGrid({ view }: { view: StageView }) {
  const { height, screenInv, width } = view;
  const line = { stroke: GRID_COLOR, strokeWidth: screenInv };
  return (
    <Group listening={false} name={OVERLAY}>
      {gridLines(width).map((x) => (
        <Line key={`v-${x}`} points={[x, 0, x, height]} {...line} />
      ))}
      {gridLines(height).map((y) => (
        <Line key={`h-${y}`} points={[0, y, width, y]} {...line} />
      ))}
    </Group>
  );
}

function UserGuide({
  index,
  position,
  refs,
  type,
  view,
}: {
  index: number;
  position: number;
  refs: StageRefs;
  type: GuideType;
  view: StageView;
}) {
  const store = useEditorStoreApi();
  const isMovable = useEditorStore((s) => s.activeTool === "select");
  const isAcross = type === "h";
  const place = isAcross ? { x: 0, y: position } : { x: position, y: 0 };
  return (
    <Line
      {...place}
      dragBoundFunc={({ x, y }) =>
        isAcross ? { x: view.offsetX, y } : { x, y: view.offsetY }
      }
      draggable={isMovable}
      hitStrokeWidth={8 * view.screenInv}
      listening={isMovable}
      name={OVERLAY}
      onDragEnd={({ target }) => {
        const moved = isAcross ? target.y() : target.x();
        const end = (isAcross ? view.height : view.width) + REMOVE_DISTANCE;
        target.position(place);
        setCursor(refs, "default");
        const { moveGuide, removeGuide } = store.getState();
        if (moved < -REMOVE_DISTANCE || moved > end) {
          removeGuide(type, index);
        } else {
          moveGuide(type, index, moved);
        }
      }}
      onMouseEnter={() => setCursor(refs, isAcross ? "ns-resize" : "ew-resize")}
      onMouseLeave={() => setCursor(refs, "default")}
      points={isAcross ? [0, 0, view.width, 0] : [0, 0, 0, view.height]}
      stroke={UI_COLOR}
      strokeWidth={view.screenInv}
    />
  );
}

export function UserGuides({
  refs,
  view,
}: {
  refs: StageRefs;
  view: StageView;
}) {
  const guides = useEditorStore((s) => s.userGuides);
  return (["h", "v"] as const).flatMap((type) =>
    guides[type].map((position, i) => (
      <UserGuide
        index={i}
        // biome-ignore lint/suspicious/noArrayIndexKey: a guide is only known by its place in the list
        key={`${type}-${i}`}
        position={position}
        refs={refs}
        type={type}
        view={view}
      />
    ))
  );
}

/** A line with a tick at both ends. */
function SnapLine({
  line,
  type,
  view,
}: {
  line: SnapGuideLine;
  type: GuideType;
  view: StageView;
}) {
  const { end, pos, start } = line;
  const tick = 5 * view.screenInv;
  const parts = [
    [start, pos, end, pos],
    [start, pos - tick, start, pos + tick],
    [end, pos - tick, end, pos + tick],
  ];
  return parts.map(([a = 0, b = 0, c = 0, d = 0], i) => (
    <Line
      // biome-ignore lint/suspicious/noArrayIndexKey: always the same three parts
      key={i}
      points={type === "h" ? [a, b, c, d] : [b, a, d, c]}
      stroke={SNAP_COLOR}
      strokeWidth={1.5 * view.screenInv}
    />
  ));
}

export function SnapLines({
  guides,
  view,
}: {
  guides: SnapGuides;
  view: StageView;
}) {
  return (
    <Group listening={false} name={OVERLAY}>
      {guides.vertical.map((line) => (
        <SnapLine key={`v-${line.pos}`} line={line} type="v" view={view} />
      ))}
      {guides.horizontal.map((line) => (
        <SnapLine key={`h-${line.pos}`} line={line} type="h" view={view} />
      ))}
    </Group>
  );
}
