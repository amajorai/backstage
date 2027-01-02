// The zooms of a style by hand: how close they go and how fast they move.

import { SliderField } from "@/studio/components/SliderField";
import { FieldGroup } from "@/studio/components/title-style-fields";
import { formatPercent } from "@/studio/lib/format";
import { STYLE_LIMITS } from "@/studio/presets/edit-style/sanitize";
import type { ZoomRule } from "@/studio/presets/edit-style/types";
import type { PartFieldsProps } from "@/studio/references/components/choice-field";
import { seconds } from "@/studio/references/components/style-words";

export const ZoomFields = ({ value, onChange }: PartFieldsProps<ZoomRule>) => (
  <FieldGroup title="Zooms already in the video">
    <SliderField
      format={(scale) => `${formatPercent(scale - 1)} closer`}
      historyLabel="Zoom size"
      label="Zoom size"
      max={STYLE_LIMITS.zoomScale.max}
      min={STYLE_LIMITS.zoomScale.min}
      onChange={(scale) => onChange({ scale })}
      step={0.05}
      value={value.scale}
    />
    <SliderField
      format={(ms) => (ms === 0 ? "At once" : seconds(ms))}
      historyLabel="Time to zoom in"
      label="Time to zoom in"
      max={STYLE_LIMITS.zoomEaseMs.max}
      min={STYLE_LIMITS.zoomEaseMs.min}
      onChange={(easeMs) => onChange({ easeMs })}
      step={50}
      value={value.easeMs}
    />
  </FieldGroup>
);
