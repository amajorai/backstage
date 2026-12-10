// The caption style controls: how words appear (reveal, entrance, highlight)
// and how they look (font, colours, outline, shadow, background). Every
// change is one undo step; a slider drag is one too.

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import type { ReactNode } from "react";
import { ColorField } from "@/studio/components/ColorField";
import { SegmentedField } from "@/studio/components/SegmentedField";
import { SliderField } from "@/studio/components/SliderField";
import { SwitchField } from "@/studio/components/SwitchField";
import { CAPTION_FONT_SPECS } from "@/studio/lib/caption-fonts";
import { CAPTION_FONTS } from "@/studio/lib/caption-settings";
import { formatPercent } from "@/studio/lib/format";
import {
  ENTRANCE_WORDS,
  HIGHLIGHT_WORDS,
  REVEAL_WORDS,
} from "@/studio/presets/caption-style";
import {
  CAPTION_LIMITS,
  type CaptionEntrance,
  type CaptionFont,
  type CaptionHighlight,
  type CaptionReveal,
  type CaptionSettings,
} from "@/studio/types";

export type CaptionPatch = (
  patch: Partial<CaptionSettings>,
  label: string
) => void;

interface CaptionStyleFieldsProps {
  captions: CaptionSettings;
  disabled: boolean;
  onChange: CaptionPatch;
}

const optionsOf = <T extends string>(
  values: readonly T[],
  words: Record<T, string>
) => values.map((value) => ({ value, label: words[value] }));

const REVEAL_OPTIONS = optionsOf<CaptionReveal>(
  ["line", "build", "word"],
  REVEAL_WORDS
);
const ENTRANCE_OPTIONS = optionsOf<CaptionEntrance>(
  ["none", "pop", "fade", "rise", "bounce"],
  ENTRANCE_WORDS
);
const HIGHLIGHT_OPTIONS = optionsOf<CaptionHighlight>(
  ["none", "color", "spoken", "box"],
  HIGHLIGHT_WORDS
);

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="flex flex-col gap-3 pt-1">
    <p className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
      {title}
    </p>
    {children}
  </div>
);

const formatTimes = (value: number) => `${value.toFixed(2)}x`;

/** How the words come in: reveal, entrance and the spoken word's highlight. */
export const CaptionAnimationFields = ({
  captions,
  disabled,
  onChange,
}: CaptionStyleFieldsProps) => (
  <Group title="Animation">
    <SegmentedField
      disabled={disabled}
      label="Words appear"
      onChange={(reveal) => onChange({ reveal }, "Caption reveal")}
      options={REVEAL_OPTIONS}
      value={captions.reveal}
    />
    <SegmentedField
      disabled={disabled}
      label="Entrance"
      onChange={(entrance) => onChange({ entrance }, "Caption entrance")}
      options={ENTRANCE_OPTIONS}
      value={captions.entrance}
    />
    {captions.entrance === "none" ? null : (
      <SliderField
        disabled={disabled}
        format={(value) => `${Math.round(value)} ms`}
        historyLabel="Entrance length"
        label="Entrance length"
        max={CAPTION_LIMITS.entranceMs.max}
        min={CAPTION_LIMITS.entranceMs.min}
        onChange={(entranceMs) => onChange({ entranceMs }, "Entrance length")}
        step={10}
        value={captions.entranceMs}
      />
    )}
    <SegmentedField
      disabled={disabled}
      label="Highlight the spoken word"
      onChange={(highlight) => onChange({ highlight }, "Caption highlight")}
      options={HIGHLIGHT_OPTIONS}
      value={captions.highlight}
    />
    {captions.highlight === "none" ? null : (
      <fieldset className="flex" disabled={disabled}>
        <ColorField
          historyLabel="Highlight colour"
          label="Highlight colour"
          onChange={(highlightColor) =>
            onChange({ highlightColor }, "Highlight colour")
          }
          value={captions.highlightColor}
        />
      </fieldset>
    )}
    <SliderField
      disabled={disabled}
      format={formatTimes}
      historyLabel="Spoken word size"
      label="Spoken word size"
      max={CAPTION_LIMITS.activeScale.max}
      min={CAPTION_LIMITS.activeScale.min}
      onChange={(activeScale) => onChange({ activeScale }, "Spoken word size")}
      step={0.01}
      value={captions.activeScale}
    />
    {captions.reveal === "line" ? (
      <SliderField
        disabled={disabled}
        format={formatPercent}
        historyLabel="Words not yet said"
        label="Words not yet said"
        max={CAPTION_LIMITS.upcomingOpacity.max}
        min={CAPTION_LIMITS.upcomingOpacity.min}
        onChange={(upcomingOpacity) =>
          onChange({ upcomingOpacity }, "Words not yet said")
        }
        step={0.05}
        value={captions.upcomingOpacity}
      />
    ) : null}
  </Group>
);

/** How the words look: font, colours, outline, shadow and background. */
export const CaptionTextFields = ({
  captions,
  disabled,
  onChange,
}: CaptionStyleFieldsProps) => {
  const spec = CAPTION_FONT_SPECS[captions.font];
  return (
    <Group title="Text">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-muted-foreground text-xs">Font</span>
        <Select
          disabled={disabled}
          onValueChange={(value) => {
            if (value && value in CAPTION_FONT_SPECS) {
              onChange({ font: value as CaptionFont }, "Caption font");
            }
          }}
          value={captions.font}
        >
          <SelectTrigger aria-label="Font" className="h-8 w-full text-xs">
            <SelectValue>{spec.label}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {CAPTION_FONTS.map((font) => (
              <SelectItem key={font} value={font}>
                <span
                  style={{
                    fontFamily: CAPTION_FONT_SPECS[font].family,
                    fontWeight: 600,
                  }}
                >
                  {CAPTION_FONT_SPECS[font].label}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {spec.minWeight === spec.maxWeight ? null : (
        <SliderField
          disabled={disabled}
          format={(value) => `${Math.round(value)}`}
          historyLabel="Caption weight"
          label="Weight"
          max={spec.maxWeight}
          min={spec.minWeight}
          onChange={(weight) => onChange({ weight }, "Caption weight")}
          step={100}
          value={Math.min(
            spec.maxWeight,
            Math.max(spec.minWeight, captions.weight)
          )}
        />
      )}
      <SwitchField
        checked={captions.uppercase}
        disabled={disabled}
        label="All capitals"
        onChange={(uppercase) =>
          onChange({ uppercase }, uppercase ? "Capitals on" : "Capitals off")
        }
      />
      <fieldset className="flex gap-2" disabled={disabled}>
        <ColorField
          historyLabel="Text colour"
          label="Text"
          onChange={(textColor) => onChange({ textColor }, "Text colour")}
          value={captions.textColor}
        />
        <ColorField
          historyLabel="Outline colour"
          label="Outline"
          onChange={(strokeColor) =>
            onChange({ strokeColor }, "Outline colour")
          }
          value={captions.strokeColor}
        />
      </fieldset>
      <SliderField
        disabled={disabled}
        format={(value) =>
          formatPercent(value / CAPTION_LIMITS.strokeWidth.max)
        }
        historyLabel="Outline width"
        label="Outline width"
        max={CAPTION_LIMITS.strokeWidth.max}
        min={CAPTION_LIMITS.strokeWidth.min}
        onChange={(strokeWidth) => onChange({ strokeWidth }, "Outline width")}
        step={0.005}
        value={captions.strokeWidth}
      />
      <SliderField
        disabled={disabled}
        format={formatPercent}
        historyLabel="Caption shadow"
        label="Shadow"
        max={CAPTION_LIMITS.shadow.max}
        min={CAPTION_LIMITS.shadow.min}
        onChange={(shadow) => onChange({ shadow }, "Caption shadow")}
        step={0.05}
        value={captions.shadow}
      />
      <fieldset className="flex" disabled={disabled}>
        <ColorField
          historyLabel="Background colour"
          label="Background"
          onChange={(plateColor) =>
            onChange({ plateColor }, "Background colour")
          }
          value={captions.plateColor}
        />
      </fieldset>
      <SliderField
        disabled={disabled}
        format={formatPercent}
        historyLabel="Background opacity"
        label="Background opacity"
        max={CAPTION_LIMITS.plateOpacity.max}
        min={CAPTION_LIMITS.plateOpacity.min}
        onChange={(plateOpacity) =>
          onChange({ plateOpacity }, "Background opacity")
        }
        step={0.05}
        value={captions.plateOpacity}
      />
    </Group>
  );
};
