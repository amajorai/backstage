// The captions of a style by hand, with the same controls as the editor.

import {
  CaptionAnimationFields,
  CaptionTextFields,
} from "@/studio/components/caption-style-fields";
import { CaptionStylePreview } from "@/studio/components/caption-style-preview";
import { SegmentedField } from "@/studio/components/SegmentedField";
import { SliderField } from "@/studio/components/SliderField";
import { FieldGroup } from "@/studio/components/title-style-fields";
import { formatPercent } from "@/studio/lib/format";
import {
  type CaptionStyle,
  pickCaptionStyle,
} from "@/studio/presets/caption-style";
import type { PartFieldsProps } from "@/studio/references/components/choice-field";
import {
  type CaptionSettings,
  DEFAULT_CAPTION_SETTINGS,
  MAX_CAPTION_SIZE,
  MAX_CAPTION_WORDS,
  MIN_CAPTION_SIZE,
  MIN_CAPTION_WORDS,
} from "@/studio/types";

const SAMPLE_WORDS = ["Make", "every", "word", "pop"] as const;

const POSITIONS = [
  { value: "bottom", label: "Bottom" },
  { value: "middle", label: "Middle" },
  { value: "top", label: "Top" },
] as const satisfies readonly {
  value: CaptionStyle["position"];
  label: string;
}[];

export const CaptionFields = ({
  value,
  onChange,
}: PartFieldsProps<CaptionStyle>) => {
  // The editor's fields take all caption settings; a style has no more
  // than their look.
  const captions: CaptionSettings = {
    ...DEFAULT_CAPTION_SETTINGS,
    ...value,
    enabled: true,
  };
  const change = (patch: Partial<CaptionSettings>) =>
    onChange(pickCaptionStyle({ ...captions, ...patch }));
  return (
    <>
      <div className="flex flex-col gap-3">
        <CaptionStylePreview
          className="h-auto w-full max-w-80 rounded-md border border-foreground/10"
          height={180}
          look={captions}
          replayOnChange
          width={320}
          words={SAMPLE_WORDS}
        />
        <FieldGroup title="Place">
          <SegmentedField
            label="Position"
            onChange={(position) => onChange({ position })}
            options={POSITIONS}
            value={value.position}
          />
          <SliderField
            format={formatPercent}
            historyLabel="Caption size"
            label="Size"
            max={MAX_CAPTION_SIZE}
            min={MIN_CAPTION_SIZE}
            onChange={(size) => onChange({ size })}
            step={0.005}
            value={value.size}
          />
          <SliderField
            format={(words) => String(Math.round(words))}
            historyLabel="Words per line"
            label="Most words per line"
            max={MAX_CAPTION_WORDS}
            min={MIN_CAPTION_WORDS}
            onChange={(maxWordsPerLine) => onChange({ maxWordsPerLine })}
            step={1}
            value={value.maxWordsPerLine}
          />
        </FieldGroup>
        <CaptionAnimationFields
          captions={captions}
          disabled={false}
          onChange={change}
        />
      </div>
      <CaptionTextFields
        captions={captions}
        disabled={false}
        onChange={change}
      />
    </>
  );
};
