import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import { Slider } from "@repo/ui/slider";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  AlignVerticalSpaceAround,
  Link,
  Unlink,
} from "lucide-react";
import { type KeyboardEvent, type ReactNode, useId, useState } from "react";
import {
  type AlignEdge,
  countArrangeUnits,
  type DistributeAxis,
  type DistributeMode,
  getSelectionBounds,
  type LayerMoves,
  MIN_UNITS_TO_DISTRIBUTE,
  planTranslate,
} from "@/lib/layer-arrange";
import {
  frameToLayerUpdate,
  getLayerFrame,
  type LayerFrame,
  resizeFrame,
} from "@/lib/layer-geometry";
import { click as playClick } from "@/lib/sounds";
import { measureTextLayer } from "@/lib/text-measure";
import { useEditorStoreApi } from "@/stores/editor-store-context";
import type { Layer } from "@/stores/use-editor-store";

/**
 * Arrange and Position for any selection (P1): align and distribute buttons,
 * and numeric X, Y, W, H and rotation fields. Numbers are the layer's true
 * visual box (lib/layer-geometry.ts), so an ellipse's X is its left edge and
 * a rotation turns the layer around its centre, like Canva's Position panel.
 */
interface PositionPropertiesProps {
  layers: Layer[];
  activeLayerIds: string[];
  /** Per-layer changes; `field` groups one gesture into one undo step. */
  onApply: (updates: Record<string, Partial<Layer>>, field: string) => void;
}

const NUDGE_STEP = 1;
const NUDGE_STEP_LARGE = 10;
const ROTATION_LIMIT = 180;

const ALIGN_BUTTONS: { edge: AlignEdge; label: string; icon: ReactNode }[] = [
  { edge: "left", label: "Align left", icon: <AlignStartVertical /> },
  { edge: "center", label: "Align center", icon: <AlignCenterVertical /> },
  { edge: "right", label: "Align right", icon: <AlignEndVertical /> },
  { edge: "top", label: "Align top", icon: <AlignStartHorizontal /> },
  { edge: "middle", label: "Align middle", icon: <AlignCenterHorizontal /> },
  { edge: "bottom", label: "Align bottom", icon: <AlignEndHorizontal /> },
];

const DISTRIBUTE_BUTTONS: {
  axis: DistributeAxis;
  mode: DistributeMode;
  label: string;
  icon: ReactNode;
}[] = [
  {
    axis: "horizontal",
    mode: "spacing",
    label: "Space evenly horizontally",
    icon: <AlignHorizontalSpaceAround />,
  },
  {
    axis: "vertical",
    mode: "spacing",
    label: "Space evenly vertically",
    icon: <AlignVerticalSpaceAround />,
  },
  {
    axis: "horizontal",
    mode: "centers",
    label: "Distribute centers horizontally",
    icon: <AlignHorizontalDistributeCenter />,
  },
  {
    axis: "vertical",
    mode: "centers",
    label: "Distribute centers vertically",
    icon: <AlignVerticalDistributeCenter />,
  },
];

/** Image-like layers keep their aspect by default (as the image panel did). */
const KEEPS_ASPECT_BY_DEFAULT = new Set<Layer["type"]>([
  "image",
  "animated-image",
  "svg",
  "draw",
]);

const formatNumber = (value: number): string => {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? "0" : String(rounded);
};

/** Rotation in (-180, 180]. */
const normalizeRotation = (degrees: number): number => {
  const r = ((((degrees + ROTATION_LIMIT) % 360) + 360) % 360) - ROTATION_LIMIT;
  return r === -ROTATION_LIMIT ? ROTATION_LIMIT : r;
};

const movesToUpdates = (moves: LayerMoves): Record<string, Partial<Layer>> => {
  const updates: Record<string, Partial<Layer>> = {};
  for (const [id, to] of moves) {
    updates[id] = { x: to.x, y: to.y };
  }
  return updates;
};

interface NumberFieldProps {
  label: string;
  /** Hide the visible label (the box still has it as its accessible name). */
  hideLabel?: boolean;
  value: number;
  onCommit: (value: number) => void;
  disabled?: boolean;
  title?: string;
}

/**
 * Number box that commits on Enter or blur (typing "-" or clearing the box
 * never moves the layer), reverts on Escape, and steps with the arrow keys
 * (Shift for 10), like the Position fields in Canva and Figma.
 */
function NumberField({
  label,
  hideLabel = false,
  value,
  onCommit,
  disabled = false,
  title,
}: NumberFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) {
      return;
    }
    const parsed = Number(draft);
    setDraft(null);
    if (draft.trim() !== "" && Number.isFinite(parsed)) {
      onCommit(parsed);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      commit();
      e.currentTarget.blur();
    } else if (e.key === "Escape") {
      setDraft(null);
      e.currentTarget.blur();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const step = e.shiftKey ? NUDGE_STEP_LARGE : NUDGE_STEP;
      const parsed = draft === null ? value : Number(draft);
      const current = Number.isFinite(parsed) ? parsed : value;
      setDraft(null);
      onCommit(current + (e.key === "ArrowUp" ? step : -step));
    }
  };

  return (
    <div className="min-w-0 flex-1">
      {!hideLabel && (
        <label
          className="mb-1 block text-muted-foreground text-xs"
          htmlFor={id}
        >
          {label}
        </label>
      )}
      <Input
        aria-label={hideLabel ? label : undefined}
        className="h-8 text-xs tabular-nums"
        disabled={disabled}
        id={id}
        inputMode="decimal"
        onBlur={commit}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onKeyDown={handleKeyDown}
        title={title}
        value={draft ?? formatNumber(value)}
      />
    </div>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <span className="mb-2 block font-medium text-muted-foreground text-xs">
      {children}
    </span>
  );
}

interface ArrangeButtonsProps {
  activeLayerIds: string[];
  unitCount: number;
  showDistribute: boolean;
}

function ArrangeButtons({
  activeLayerIds,
  unitCount,
  showDistribute,
}: ArrangeButtonsProps) {
  const editorStore = useEditorStoreApi();
  const alignTarget = unitCount === 1 ? " to page" : "";
  const canDistribute = unitCount >= MIN_UNITS_TO_DISTRIBUTE;

  const align = (edge: AlignEdge) => {
    playClick();
    editorStore.getState().alignLayers(activeLayerIds, [edge]);
  };

  const distribute = (axis: DistributeAxis, mode: DistributeMode) => {
    playClick();
    editorStore.getState().distributeLayers(activeLayerIds, axis, mode);
  };

  return (
    <div>
      <SectionLabel>Arrange</SectionLabel>
      <div className="grid grid-cols-6 gap-1">
        {ALIGN_BUTTONS.map(({ edge, label, icon }) => (
          <Button
            aria-label={`${label}${alignTarget}`}
            className="h-8 w-full [&_svg]:size-4"
            key={edge}
            onClick={() => align(edge)}
            size="icon-sm"
            title={`${label}${alignTarget}`}
            variant="ghost"
          >
            {icon}
          </Button>
        ))}
      </div>
      {showDistribute && (
        <div className="mt-1 grid grid-cols-4 gap-1">
          {DISTRIBUTE_BUTTONS.map(({ axis, mode, label, icon }) => (
            <Button
              aria-label={label}
              className="h-8 w-full [&_svg]:size-4"
              disabled={!canDistribute}
              key={`${axis}-${mode}`}
              onClick={() => distribute(axis, mode)}
              size="icon-sm"
              title={
                canDistribute ? label : `${label} (select 3 or more items)`
              }
              variant="ghost"
            >
              {icon}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

interface RotationFieldProps {
  rotation: number;
  onChange: (rotation: number) => void;
}

function RotationField({ rotation, onChange }: RotationFieldProps) {
  const shown = normalizeRotation(rotation);
  return (
    <div>
      <span className="mb-1 block text-muted-foreground text-xs">Rotation</span>
      <div className="flex items-center gap-2">
        <Slider
          aria-label="Rotation"
          className="flex-1"
          max={ROTATION_LIMIT}
          min={-ROTATION_LIMIT}
          onValueChange={([v]) => onChange(v)}
          step={1}
          value={[shown]}
        />
        <div className="w-16 shrink-0">
          <NumberField
            hideLabel
            label="Rotation"
            onCommit={(v) => onChange(normalizeRotation(v))}
            title="Rotation in degrees, around the centre"
            value={shown}
          />
        </div>
      </div>
    </div>
  );
}

interface AspectToggleProps {
  keepAspect: boolean;
  onToggle: () => void;
}

function AspectToggle({ keepAspect, onToggle }: AspectToggleProps) {
  const label = keepAspect ? "Unlock aspect ratio" : "Lock aspect ratio";
  return (
    <Button
      aria-label={label}
      className="size-8 shrink-0"
      onClick={onToggle}
      size="icon"
      title={label}
      variant="ghost"
    >
      {keepAspect ? <Link className="size-3" /> : <Unlink className="size-3" />}
    </Button>
  );
}

/** Aspect lock of one layer: images keep their saved flag, others a local one. */
const useKeepAspect = (
  single: Layer | null
): [boolean, (next: boolean) => void] => {
  const [override, setOverride] = useState<boolean | null>(null);
  if (!single) {
    return [false, setOverride];
  }
  if (single.type === "image") {
    return [single.lockAspectRatio ?? true, setOverride];
  }
  return [override ?? KEEPS_ASPECT_BY_DEFAULT.has(single.type), setOverride];
};

export function PositionProperties({
  layers,
  activeLayerIds,
  onApply,
}: PositionPropertiesProps) {
  const selected = layers.filter((l) => activeLayerIds.includes(l.id));
  const single = selected.length === 1 ? selected[0] : null;
  const [keepAspect, setKeepAspect] = useKeepAspect(single);

  if (selected.length === 0) {
    return null;
  }

  // A single non-group layer gets the full frame; a group or a multi-selection
  // gets the selection box (move only; group scale and rotation come with P2)
  const frame: LayerFrame | null =
    single && single.type !== "group"
      ? getLayerFrame(single, measureTextLayer)
      : null;
  const box =
    frame ?? getSelectionBounds(layers, activeLayerIds, measureTextLayer);
  const isText = single?.type === "text";

  const applyFrame = (next: LayerFrame, field: string) => {
    if (!single) {
      return;
    }
    const placement = frameToLayerUpdate(single, next, measureTextLayer);
    if (placement) {
      onApply({ [single.id]: placement }, field);
    }
  };

  const setPosition = (axis: "x" | "y", value: number) => {
    if (frame) {
      applyFrame({ ...frame, [axis]: value }, axis);
      return;
    }
    if (!box) {
      return;
    }
    const dx = axis === "x" ? value - box.x : 0;
    const dy = axis === "y" ? value - box.y : 0;
    const moves = planTranslate(layers, activeLayerIds, dx, dy);
    if (moves.size > 0) {
      onApply(movesToUpdates(moves), axis);
    }
  };

  const setSize = (field: "width" | "height", value: number) => {
    if (frame) {
      applyFrame(
        resizeFrame(frame, field, value, keepAspect && !isText),
        field
      );
    }
  };

  const toggleAspect = () => {
    playClick();
    if (single?.type === "image") {
      onApply(
        { [single.id]: { lockAspectRatio: !keepAspect } },
        "lockAspectRatio"
      );
    } else {
      setKeepAspect(!keepAspect);
    }
  };

  return (
    <div className="space-y-3">
      <ArrangeButtons
        activeLayerIds={activeLayerIds}
        showDistribute={selected.length > 1}
        unitCount={countArrangeUnits(layers, activeLayerIds)}
      />

      {box && (
        <div className="space-y-2">
          <SectionLabel>Position</SectionLabel>
          <div className="flex gap-2">
            <NumberField
              label="X"
              onCommit={(v) => setPosition("x", v)}
              value={box.x}
            />
            <NumberField
              label="Y"
              onCommit={(v) => setPosition("y", v)}
              value={box.y}
            />
          </div>
          <div className="flex items-end gap-1">
            <NumberField
              disabled={!frame}
              label="W"
              onCommit={(v) => setSize("width", v)}
              title={frame ? undefined : "Size of the selection"}
              value={box.width}
            />
            {frame && !isText ? (
              <AspectToggle keepAspect={keepAspect} onToggle={toggleAspect} />
            ) : (
              <span className="size-8 shrink-0" />
            )}
            <NumberField
              disabled={!frame || isText}
              label="H"
              onCommit={(v) => setSize("height", v)}
              title={isText ? "Text height follows its content" : undefined}
              value={box.height}
            />
          </div>
          {frame && (
            <RotationField
              onChange={(rotation) =>
                applyFrame({ ...frame, rotation }, "rotation")
              }
              rotation={frame.rotation}
            />
          )}
        </div>
      )}
    </div>
  );
}
