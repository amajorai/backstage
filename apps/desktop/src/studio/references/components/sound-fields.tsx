// The sound of a style by hand: how loud the voice is.

import { SliderField } from "@/studio/components/SliderField";
import { FieldGroup } from "@/studio/components/title-style-fields";
import { STYLE_LIMITS } from "@/studio/presets/edit-style/sanitize";
import type { SoundRule } from "@/studio/presets/edit-style/types";
import type { PartFieldsProps } from "@/studio/references/components/choice-field";
import { loudnessWords } from "@/studio/references/components/style-words";

export const SoundFields = ({
  value,
  onChange,
}: PartFieldsProps<SoundRule>) => (
  <FieldGroup title="Voice">
    <SliderField
      format={loudnessWords}
      historyLabel="Loudness of the voice"
      label="Loudness of the voice"
      max={STYLE_LIMITS.loudness.max}
      min={STYLE_LIMITS.loudness.min}
      onChange={(loudness) => onChange({ loudness })}
      step={0.5}
      value={value.loudness}
    />
  </FieldGroup>
);
