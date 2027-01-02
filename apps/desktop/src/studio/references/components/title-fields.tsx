// The titles of a style by hand: the title at the start, where titles sit,
// how they come and go, and their text, with the editor's own controls.

import { SliderField } from "@/studio/components/SliderField";
import { SwitchField } from "@/studio/components/SwitchField";
import {
  FieldGroup,
  TitleDecorFields,
  TitleTextFields,
} from "@/studio/components/title-style-fields";
import { formatPercent } from "@/studio/lib/format";
import { STYLE_LIMITS } from "@/studio/presets/edit-style/sanitize";
import type { TitleRule } from "@/studio/presets/edit-style/types";
import {
  ANIMATION_TYPES,
  ANIMATION_WORDS,
  TITLE_LIMITS,
  type TitleStyle,
} from "@/studio/presets/title-style";
import {
  ChoiceField,
  type PartFieldsProps,
} from "@/studio/references/components/choice-field";
import { seconds } from "@/studio/references/components/style-words";
import type {
  ItemAnimation,
  ItemAnimationType,
  TextStyle,
} from "@/studio/types";

const DEFAULT_ANIMATION_MS = 400;

const ANIMATIONS: readonly {
  value: ItemAnimationType | "none";
  label: string;
}[] = [
  { value: "none", label: "None" },
  ...ANIMATION_TYPES.map((value) => ({ value, label: ANIMATION_WORDS[value] })),
];

interface AnimationFieldsProps {
  label: string;
  animation: ItemAnimation | null;
  onChange: (animation: ItemAnimation | null) => void;
}

const AnimationFields = ({
  label,
  animation,
  onChange,
}: AnimationFieldsProps) => (
  <>
    <ChoiceField
      label={label}
      onChange={(type) =>
        onChange(
          type === "none"
            ? null
            : {
                type,
                durationMs: animation?.durationMs ?? DEFAULT_ANIMATION_MS,
              }
        )
      }
      options={ANIMATIONS}
      value={animation?.type ?? "none"}
    />
    {animation ? (
      <SliderField
        format={(ms) => `${(ms / 1000).toFixed(2)} s`}
        historyLabel={`${label} length`}
        label={`${label} length`}
        max={TITLE_LIMITS.animationMs.max}
        min={TITLE_LIMITS.animationMs.min}
        onChange={(durationMs) => onChange({ ...animation, durationMs })}
        step={50}
        value={animation.durationMs}
      />
    ) : null}
  </>
);

export const TitleFields = ({
  value,
  onChange,
}: PartFieldsProps<TitleRule>) => {
  const { look } = value;
  const setLook = (patch: Partial<TitleStyle>) =>
    onChange({ look: { ...look, ...patch } });
  const text: TextStyle = { ...look.style, content: look.sample };
  const setText = (patch: Partial<TextStyle>) => {
    const { content: _content, ...style } = { ...text, ...patch };
    setLook({ style });
  };
  return (
    <>
      <div className="flex flex-col gap-3">
        <FieldGroup title="Start of the video">
          <SwitchField
            checked={value.openingTitle}
            description="The name of your project, when the video has no title there yet."
            label="Start with a title"
            onChange={(openingTitle) => onChange({ openingTitle })}
          />
          {value.openingTitle ? (
            <>
              <SliderField
                format={seconds}
                historyLabel="Title length"
                label="How long it shows"
                max={STYLE_LIMITS.openingTitleMs.max}
                min={STYLE_LIMITS.openingTitleMs.min}
                onChange={(openingTitleMs) => onChange({ openingTitleMs })}
                step={100}
                value={value.openingTitleMs}
              />
              <SwitchField
                checked={value.uppercase}
                label="In capitals"
                onChange={(uppercase) => onChange({ uppercase })}
              />
            </>
          ) : null}
        </FieldGroup>
        <FieldGroup title="Place">
          <SliderField
            format={formatPercent}
            historyLabel="Move title"
            label="Across"
            max={1}
            min={0}
            onChange={(x) => setLook({ x })}
            step={0.005}
            value={look.x}
          />
          <SliderField
            format={formatPercent}
            historyLabel="Move title"
            label="Down"
            max={1}
            min={0}
            onChange={(y) => setLook({ y })}
            step={0.005}
            value={look.y}
          />
        </FieldGroup>
        <FieldGroup title="Animation">
          <AnimationFields
            animation={look.animationIn}
            label="Comes in"
            onChange={(animationIn) => setLook({ animationIn })}
          />
          <AnimationFields
            animation={look.animationOut}
            label="Goes out"
            onChange={(animationOut) => setLook({ animationOut })}
          />
        </FieldGroup>
      </div>
      <div className="flex flex-col gap-3">
        <TitleTextFields onChange={setText} style={text} />
        <TitleDecorFields onChange={setText} style={text} />
      </div>
    </>
  );
};
