import { Circle, MousePointer2 } from "lucide-react";
import { InspectorSection } from "@/studio/components/InspectorSection";
import { SegmentedField } from "@/studio/components/SegmentedField";
import { SliderField } from "@/studio/components/SliderField";
import { SwitchField } from "@/studio/components/SwitchField";
import { formatPercent } from "@/studio/lib/format";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";
import type { CursorStyle } from "@/studio/types";

const STYLE_OPTIONS = [
  {
    value: "arrow" as CursorStyle,
    label: "Arrow",
    icon: <MousePointer2 aria-hidden="true" className="size-3.5" />,
  },
  {
    value: "circle" as CursorStyle,
    label: "Circle",
    icon: <Circle aria-hidden="true" className="size-3.5" />,
  },
];

/** Idle time a newly enabled "hide when idle" starts with. */
const DEFAULT_IDLE_HIDE_MS = 2000;

export const CursorSection = () => {
  const store = useVideoEditorStore();
  const cursor = useVideoEditor((state) => state.edit.cursor);
  const hasData = useVideoEditor((state) => state.sampler.hasData);
  const update = store.getState().updateCursor;
  const disabled = !(hasData && cursor.show);

  return (
    <InspectorSection title="Cursor">
      {!hasData && (
        <p className="text-[11px] text-muted-foreground">
          This recording has no cursor data, so the editor cannot draw a cursor
          or click effects.
        </p>
      )}
      <SwitchField
        checked={cursor.show}
        disabled={!hasData}
        label="Show cursor"
        onChange={(show) =>
          update({ show }, show ? "Show cursor" : "Hide cursor")
        }
      />
      <SegmentedField
        disabled={disabled}
        label="Style"
        onChange={(style) => update({ style }, "Cursor style")}
        options={STYLE_OPTIONS}
        value={cursor.style}
      />
      <SliderField
        disabled={disabled}
        format={(value) => `${value.toFixed(1)}x`}
        historyLabel="Cursor size"
        label="Size"
        max={4}
        min={0.5}
        onChange={(size) => update({ size }, "Cursor size")}
        step={0.1}
        value={cursor.size}
      />
      <SliderField
        disabled={disabled}
        format={formatPercent}
        historyLabel="Cursor smoothing"
        label="Smoothing"
        max={1}
        min={0}
        onChange={(smoothing) => update({ smoothing }, "Cursor smoothing")}
        step={0.01}
        value={cursor.smoothing}
      />
      <SwitchField
        checked={cursor.clickEffect}
        disabled={disabled}
        label="Click effect"
        onChange={(clickEffect) => update({ clickEffect }, "Click effect")}
      />
      <SwitchField
        checked={cursor.hideWhenIdleMs > 0}
        disabled={disabled}
        label="Hide when idle"
        onChange={(on) =>
          update(
            { hideWhenIdleMs: on ? DEFAULT_IDLE_HIDE_MS : 0 },
            "Hide when idle"
          )
        }
      />
      {cursor.hideWhenIdleMs > 0 && (
        <SliderField
          disabled={disabled}
          format={(value) => `${(value / 1000).toFixed(1)} s`}
          historyLabel="Idle time"
          label="Hide after"
          max={10_000}
          min={500}
          onChange={(hideWhenIdleMs) => update({ hideWhenIdleMs }, "Idle time")}
          step={100}
          value={cursor.hideWhenIdleMs}
        />
      )}
    </InspectorSection>
  );
};
