// The pace of a style by hand: how often it cuts and how long a pause may be.

import { SliderField } from "@/studio/components/SliderField";
import { SwitchField } from "@/studio/components/SwitchField";
import { FieldGroup } from "@/studio/components/title-style-fields";
import { formatPercent } from "@/studio/lib/format";
import { STYLE_LIMITS } from "@/studio/presets/edit-style/sanitize";
import type { PaceRule } from "@/studio/presets/edit-style/types";
import type { PartFieldsProps } from "@/studio/references/components/choice-field";
import { seconds } from "@/studio/references/components/style-words";

/** The longest pause a style starts with when shortening is switched on. */
const DEFAULT_MAX_SILENCE_MS = 1000;

const whole = (value: number): string => String(Math.round(value));

export const PaceFields = ({ value, onChange }: PartFieldsProps<PaceRule>) => {
  const cutsOff = value.cutsPerMinute === 0;
  return (
    <>
      <FieldGroup title="Cuts">
        <SliderField
          format={(cuts) => (cuts === 0 ? "As they are" : whole(cuts))}
          historyLabel="Cuts a minute"
          label="Cuts a minute"
          max={STYLE_LIMITS.cutsPerMinute.max}
          min={STYLE_LIMITS.cutsPerMinute.min}
          onChange={(cutsPerMinute) => onChange({ cutsPerMinute })}
          step={1}
          value={value.cutsPerMinute}
        />
        <SliderField
          disabled={cutsOff}
          format={whole}
          historyLabel="Cuts in the first 5 seconds"
          label="Cuts in the first 5 seconds"
          max={STYLE_LIMITS.hookCuts.max}
          min={STYLE_LIMITS.hookCuts.min}
          onChange={(hookCuts) => onChange({ hookCuts })}
          step={1}
          value={value.hookCuts}
        />
        <SliderField
          disabled={cutsOff}
          format={(size) =>
            size <= 1
              ? "Off, adds no cuts"
              : `${formatPercent(size - 1)} closer`
          }
          historyLabel="Every second shot"
          label="Every second shot"
          max={STYLE_LIMITS.punchIn.max}
          min={STYLE_LIMITS.punchIn.min}
          onChange={(punchIn) => onChange({ punchIn })}
          step={0.01}
          value={value.punchIn}
        />
      </FieldGroup>
      <FieldGroup title="Pauses">
        <SwitchField
          checked={value.maxSilenceMs !== null}
          description="Cuts the quiet part out of long pauses in speech."
          label="Shorten long pauses"
          onChange={(on) =>
            onChange({ maxSilenceMs: on ? DEFAULT_MAX_SILENCE_MS : null })
          }
        />
        {value.maxSilenceMs === null ? null : (
          <SliderField
            format={seconds}
            historyLabel="Longest pause"
            label="Longest pause"
            max={STYLE_LIMITS.maxSilenceMs.max}
            min={STYLE_LIMITS.maxSilenceMs.min}
            onChange={(maxSilenceMs) => onChange({ maxSilenceMs })}
            step={50}
            value={value.maxSilenceMs}
          />
        )}
      </FieldGroup>
    </>
  );
};
