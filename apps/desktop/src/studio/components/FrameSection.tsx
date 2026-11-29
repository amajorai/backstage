import { NativeSelect, NativeSelectOption } from "@repo/ui/native-select";
import { useId } from "react";
import * as sounds from "@/lib/sounds";
import { InspectorSection } from "@/studio/components/InspectorSection";
import { SliderField } from "@/studio/components/SliderField";
import { formatPercent } from "@/studio/lib/format";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";
import type { AspectRatio } from "@/studio/types";

const ASPECT_OPTIONS: readonly { value: AspectRatio; label: string }[] = [
  { value: "auto", label: "Auto (recording)" },
  { value: "16:9", label: "16:9 Landscape" },
  { value: "9:16", label: "9:16 Portrait" },
  { value: "1:1", label: "1:1 Square" },
  { value: "4:3", label: "4:3" },
  { value: "4:5", label: "4:5 Social" },
  { value: "21:9", label: "21:9 Wide" },
];

const isAspectRatio = (value: string): value is AspectRatio =>
  ASPECT_OPTIONS.some((option) => option.value === value);

export const FrameSection = () => {
  const store = useVideoEditorStore();
  const frame = useVideoEditor((state) => state.edit.frame);
  const aspectId = useId();
  const framed = frame.background.type !== "none";

  return (
    <InspectorSection title="Frame">
      <div className="flex flex-col gap-1">
        <label className="text-muted-foreground text-xs" htmlFor={aspectId}>
          Aspect ratio
        </label>
        <NativeSelect
          className="w-full"
          id={aspectId}
          onChange={(event) => {
            const { value } = event.target;
            if (isAspectRatio(value)) {
              sounds.click();
              store.getState().updateFrame({ aspect: value }, "Aspect ratio");
            }
          }}
          size="sm"
          value={frame.aspect}
        >
          {ASPECT_OPTIONS.map((option) => (
            <NativeSelectOption key={option.value} value={option.value}>
              {option.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      {!framed && (
        <p className="text-[11px] text-muted-foreground">
          Padding, corners and shadow need a background.
        </p>
      )}
      <SliderField
        disabled={!framed}
        format={formatPercent}
        historyLabel="Padding"
        label="Padding"
        max={0.4}
        min={0}
        onChange={(padding) =>
          store.getState().updateFrame({ padding }, "Padding")
        }
        step={0.005}
        value={frame.padding}
      />
      <SliderField
        disabled={!framed}
        format={formatPercent}
        historyLabel="Corner radius"
        label="Corner radius"
        max={0.5}
        min={0}
        onChange={(radius) =>
          store.getState().updateFrame({ radius }, "Corner radius")
        }
        step={0.005}
        value={frame.radius}
      />
      <SliderField
        disabled={!framed}
        format={formatPercent}
        historyLabel="Shadow"
        label="Shadow"
        max={1}
        min={0}
        onChange={(shadow) =>
          store.getState().updateFrame({ shadow }, "Shadow")
        }
        step={0.01}
        value={frame.shadow}
      />
    </InspectorSection>
  );
};
