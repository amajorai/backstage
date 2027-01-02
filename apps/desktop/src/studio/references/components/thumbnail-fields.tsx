// The thumbnail look of a style by hand: light and colours, the words, and
// where the person or thing in front stands.

import { ColorField } from "@/studio/components/ColorField";
import { SliderField } from "@/studio/components/SliderField";
import { SwitchField } from "@/studio/components/SwitchField";
import { FieldGroup } from "@/studio/components/title-style-fields";
import { formatPercent } from "@/studio/lib/format";
import {
  STYLE_LIMITS,
  THUMBNAIL_SUBJECT,
  THUMBNAIL_TEXT,
} from "@/studio/presets/edit-style/sanitize";
import type { ThumbnailRule } from "@/studio/presets/edit-style/types";
import type { PartFieldsProps } from "@/studio/references/components/choice-field";
import type {
  ColourFinding,
  ThumbnailSubject,
} from "@/studio/references/types";

type ThumbnailFieldsProps = PartFieldsProps<ThumbnailRule>;
type TextRule = NonNullable<ThumbnailRule["text"]>;

interface FractionFieldProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
}

const FractionField = ({ label, value, onChange }: FractionFieldProps) => (
  <SliderField
    format={formatPercent}
    historyLabel={label}
    label={label}
    max={1}
    min={0}
    onChange={onChange}
    step={0.01}
    value={value}
  />
);

const warmthWords = (warmth: number): string => {
  const amount = formatPercent(Math.abs(warmth));
  if (Math.round(warmth * 100) === 0) {
    return "Neutral";
  }
  return warmth > 0 ? `${amount} warmer` : `${amount} cooler`;
};

const PictureFields = ({ value, onChange }: ThumbnailFieldsProps) => {
  const { colour } = value;
  const change = (patch: Partial<ColourFinding>) =>
    onChange({ colour: { ...colour, ...patch } });
  return (
    <FieldGroup title="Picture">
      <FractionField
        label="Brightness"
        onChange={(brightness) => change({ brightness })}
        value={colour.brightness}
      />
      <FractionField
        label="Contrast"
        onChange={(contrast) => change({ contrast })}
        value={colour.contrast}
      />
      <FractionField
        label="Colour strength"
        onChange={(saturation) => change({ saturation })}
        value={colour.saturation}
      />
      <SliderField
        format={warmthWords}
        historyLabel="Warmth"
        label="Warmth"
        max={1}
        min={-1}
        onChange={(warmth) => change({ warmth })}
        step={0.01}
        value={colour.warmth}
      />
      {colour.palette.length > 0 ? (
        <div className="grid grid-cols-2 gap-2">
          {colour.palette.map((entry, index) => {
            const label = `Main colour ${index + 1}`;
            return (
              <ColorField
                historyLabel={label}
                key={label}
                label={label}
                onChange={(next) =>
                  change({
                    palette: colour.palette.map((old, place) =>
                      place === index ? next : old
                    ),
                  })
                }
                value={entry}
              />
            );
          })}
        </div>
      ) : null}
    </FieldGroup>
  );
};

const TextFields = ({
  text,
  onChange,
}: {
  text: TextRule;
  onChange: (patch: Partial<TextRule>) => void;
}) => (
  <>
    <SliderField
      format={(words) => String(Math.round(words))}
      historyLabel="Number of words"
      label="Number of words"
      max={STYLE_LIMITS.thumbnailWords.max}
      min={STYLE_LIMITS.thumbnailWords.min}
      onChange={(words) => onChange({ words })}
      step={1}
      value={text.words}
    />
    <SliderField
      format={formatPercent}
      historyLabel="Text size"
      label="Size"
      max={STYLE_LIMITS.thumbnailTextSize.max}
      min={STYLE_LIMITS.thumbnailTextSize.min}
      onChange={(size) => onChange({ size })}
      step={0.005}
      value={text.size}
    />
    <FractionField
      label="Across"
      onChange={(x) => onChange({ x })}
      value={text.x}
    />
    <FractionField
      label="Down"
      onChange={(y) => onChange({ y })}
      value={text.y}
    />
    <ColorField
      historyLabel="Text colour"
      label="Text colour"
      onChange={(textColor) => onChange({ textColor })}
      value={text.textColor}
    />
    <SwitchField
      checked={text.bold}
      label="Bold"
      onChange={(bold) => onChange({ bold })}
    />
    <SwitchField
      checked={text.uppercase}
      label="In capitals"
      onChange={(uppercase) => onChange({ uppercase })}
    />
    <SwitchField
      checked={text.strokeColor !== null}
      label="Outline"
      onChange={(on) => onChange({ strokeColor: on ? "#000000" : null })}
    />
    {text.strokeColor ? (
      <ColorField
        historyLabel="Outline colour"
        label="Outline colour"
        onChange={(strokeColor) => onChange({ strokeColor })}
        value={text.strokeColor}
      />
    ) : null}
    <SwitchField
      checked={text.plateColor !== null}
      label="Box behind the words"
      onChange={(on) => onChange({ plateColor: on ? "#000000" : null })}
    />
    {text.plateColor ? (
      <ColorField
        historyLabel="Box colour"
        label="Box colour"
        onChange={(plateColor) => onChange({ plateColor })}
        value={text.plateColor}
      />
    ) : null}
  </>
);

const SubjectFields = ({
  subject,
  onChange,
}: {
  subject: ThumbnailSubject;
  onChange: (subject: ThumbnailSubject) => void;
}) => (
  <>
    <FractionField
      label="Centre, across"
      onChange={(x) => onChange({ ...subject, x })}
      value={subject.x}
    />
    <FractionField
      label="Centre, down"
      onChange={(y) => onChange({ ...subject, y })}
      value={subject.y}
    />
    <FractionField
      label="Width"
      onChange={(width) => onChange({ ...subject, width })}
      value={subject.width}
    />
    <FractionField
      label="Height"
      onChange={(height) => onChange({ ...subject, height })}
      value={subject.height}
    />
  </>
);

export const ThumbnailFields = ({ value, onChange }: ThumbnailFieldsProps) => {
  const { text, subject } = value;
  return (
    <>
      <div className="flex flex-col gap-3">
        <PictureFields onChange={onChange} value={value} />
        <FieldGroup title="Person or thing in front">
          <SwitchField
            checked={subject !== null}
            description="Used when AI makes a thumbnail."
            label="Say where it stands"
            onChange={(on) =>
              onChange({ subject: on ? THUMBNAIL_SUBJECT : null })
            }
          />
          {subject ? (
            <SubjectFields
              onChange={(next) => onChange({ subject: next })}
              subject={subject}
            />
          ) : null}
        </FieldGroup>
      </div>
      <FieldGroup title="Words">
        <SwitchField
          checked={text !== null}
          label="Words on the thumbnail"
          onChange={(on) => onChange({ text: on ? THUMBNAIL_TEXT : null })}
        />
        {text ? (
          <TextFields
            onChange={(patch) => onChange({ text: { ...text, ...patch } })}
            text={text}
          />
        ) : null}
      </FieldGroup>
    </>
  );
};
