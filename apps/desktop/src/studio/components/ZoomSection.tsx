import { Button } from "@repo/ui/button";
import {
  Crosshair,
  MousePointer2,
  MousePointerClick,
  Trash2,
} from "lucide-react";
import * as sounds from "@/lib/sounds";
import { InspectorSection } from "@/studio/components/InspectorSection";
import { SegmentedField } from "@/studio/components/SegmentedField";
import { SliderField } from "@/studio/components/SliderField";
import { SwitchField } from "@/studio/components/SwitchField";
import { ZoomFocusPicker } from "@/studio/components/ZoomFocusPicker";
import { formatPercent } from "@/studio/lib/format";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";
import {
  DEFAULT_ZOOM_EASE_MS,
  MAX_ZOOM_SCALE,
  MIN_ZOOM_SCALE,
  type ZoomSegment,
} from "@/studio/types";

type FocusMode = ZoomSegment["focus"]["mode"];

const FOCUS_OPTIONS = [
  {
    value: "cursor" as FocusMode,
    label: "Follow cursor",
    icon: <MousePointer2 aria-hidden="true" className="size-3.5" />,
  },
  {
    value: "fixed" as FocusMode,
    label: "Fixed point",
    icon: <Crosshair aria-hidden="true" className="size-3.5" />,
  },
];

const MAX_EASE_MS = 2000;

const formatMs = (value: number): string => `${(value / 1000).toFixed(2)} s`;

export const ZoomSection = () => {
  const store = useVideoEditorStore();
  const settings = useVideoEditor((state) => state.edit.zoom);
  const zooms = useVideoEditor((state) => state.edit.zooms);
  const selection = useVideoEditor((state) => state.selection);
  const hasCursorData = useVideoEditor((state) => state.sampler.hasData);
  const pressCount = useVideoEditor((state) => state.sampler.presses.length);
  const state = store.getState();

  const selected =
    selection?.kind === "zoom"
      ? (zooms.find((zoom) => zoom.id === selection.id) ?? null)
      : null;
  const autoCount = zooms.filter((zoom) => zoom.origin === "auto").length;

  return (
    <InspectorSection title="Zoom">
      <SwitchField
        checked={settings.enabled}
        label="Zoom effects"
        onChange={(enabled) =>
          state.updateZoomSettings(
            { enabled },
            enabled ? "Zoom on" : "Zoom off"
          )
        }
      />
      <SliderField
        disabled={!settings.enabled}
        format={formatPercent}
        historyLabel="Follow cursor"
        label="Follow cursor"
        max={1}
        min={0}
        onChange={(followCursor) =>
          state.updateZoomSettings({ followCursor }, "Follow cursor")
        }
        step={0.01}
        value={settings.followCursor}
      />
      <div className="flex flex-col gap-1">
        <Button
          className="w-full"
          disabled={!hasCursorData || pressCount === 0}
          onClick={() => {
            sounds.click();
            state.regenerateAutoZooms();
          }}
          size="sm"
          variant="secondary"
        >
          <MousePointerClick />
          Generate from clicks
        </Button>
        <p
          className="text-muted-foreground text-xs tabular-nums"
          title={
            hasCursorData
              ? "Zooms you placed or changed are kept when you generate again."
              : undefined
          }
        >
          {hasCursorData
            ? `${autoCount} automatic, ${zooms.length - autoCount} manual. Yours are kept.`
            : "No cursor data in this recording, so zooms cannot be generated from clicks."}
        </p>
      </div>

      {selected ? (
        <div className="flex flex-col gap-3 rounded-xl border border-border p-3">
          <div className="flex items-center justify-between">
            <span className="font-medium text-xs">
              {selected.origin === "auto" ? "Automatic zoom" : "Selected zoom"}
            </span>
            <Button
              aria-label="Delete zoom"
              onClick={() => {
                sounds.delete_();
                state.removeZoom(selected.id);
              }}
              size="icon-xs"
              title="Delete zoom (Delete)"
              variant="destructive"
            >
              <Trash2 />
            </Button>
          </div>
          <SliderField
            format={(value) => `${value.toFixed(1)}x`}
            historyLabel="Zoom amount"
            label="Amount"
            max={MAX_ZOOM_SCALE}
            min={MIN_ZOOM_SCALE}
            onChange={(scale) =>
              state.updateZoom(selected.id, { scale }, "Zoom amount")
            }
            step={0.1}
            value={selected.scale}
          />
          <SegmentedField
            label="Focus"
            onChange={(mode) => {
              const focus =
                mode === "cursor"
                  ? ({ mode: "cursor" } as const)
                  : ({ mode: "fixed", x: 0.5, y: 0.5 } as const);
              state.updateZoom(selected.id, { focus }, "Zoom focus");
            }}
            options={FOCUS_OPTIONS}
            value={selected.focus.mode}
          />
          {selected.focus.mode === "fixed" && (
            <ZoomFocusPicker
              onPick={(x, y) =>
                state.updateZoom(
                  selected.id,
                  { focus: { mode: "fixed", x, y } },
                  "Zoom focus point"
                )
              }
              sourceMs={(selected.start + selected.end) / 2}
              x={selected.focus.x}
              y={selected.focus.y}
            />
          )}
          <SliderField
            format={formatMs}
            historyLabel="Ease in"
            label="Ease in"
            max={MAX_EASE_MS}
            min={0}
            onChange={(easeInMs) =>
              state.updateZoom(selected.id, { easeInMs }, "Ease in")
            }
            step={10}
            value={selected.easeInMs ?? DEFAULT_ZOOM_EASE_MS}
          />
          <SliderField
            format={formatMs}
            historyLabel="Ease out"
            label="Ease out"
            max={MAX_EASE_MS}
            min={0}
            onChange={(easeOutMs) =>
              state.updateZoom(selected.id, { easeOutMs }, "Ease out")
            }
            step={10}
            value={selected.easeOutMs ?? DEFAULT_ZOOM_EASE_MS}
          />
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">
          Select a zoom on the timeline, or press Z to add one.
        </p>
      )}
    </InspectorSection>
  );
};
