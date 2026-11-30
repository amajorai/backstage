import type { useDragSelection } from "@/hooks/use-drag-selection";

type SelectionBox = ReturnType<typeof useDragSelection>["selectionBox"];

/** The translucent rectangle drawn while drag-selecting grid items. */
export function SelectionBoxOverlay({ box }: { box: SelectionBox }) {
  if (!box) {
    return null;
  }
  return (
    <div
      className="pointer-events-none absolute z-50 border border-primary/50 bg-primary/20"
      style={{
        left: box.x,
        top: box.y,
        width: box.width,
        height: box.height,
      }}
    />
  );
}
