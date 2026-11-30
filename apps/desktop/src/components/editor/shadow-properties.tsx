import { Slider } from "@repo/ui/slider";
import type { ReactNode } from "react";
import { ColorField } from "@/components/editor/fields/color-field";
import { Field } from "@/components/editor/fields/field-rows";
import type { Layer, TextLayer } from "@/stores/use-editor-store";

interface ShadowPropertiesProps {
  layer: TextLayer;
  onUpdate: (updates: Partial<Layer>) => void;
}

const DEFAULT_SHADOW_COLOR = "rgba(0,0,0,0.5)";

interface LabeledSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

/** Half-width field: "Label (4px)" above a slider. */
function LabeledSlider({
  label,
  value,
  min,
  max,
  onChange,
}: LabeledSliderProps) {
  return (
    <Field className="flex-1" label={`${label} (${value}px)`}>
      <Slider
        max={max}
        min={min}
        onValueChange={(next) => onChange(next[0])}
        step={1}
        value={[value]}
      />
    </Field>
  );
}

function EffectSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="border-border border-t pt-4">
      <span className="mb-2 block text-muted-foreground text-xs">{title}</span>
      {children}
    </div>
  );
}

export function ShadowProperties({ layer, onUpdate }: ShadowPropertiesProps) {
  return (
    <>
      <EffectSection title="Shadow">
        <div className="flex gap-2">
          <Field className="flex-1" label="Color">
            <ColorField
              onChange={(shadowColor) => onUpdate({ shadowColor })}
              swatchMode="any-rgba"
              text={
                layer.shadowColor === DEFAULT_SHADOW_COLOR
                  ? "Default Shadow"
                  : layer.shadowColor
              }
              value={layer.shadowColor}
            />
          </Field>
          <LabeledSlider
            label="Blur"
            max={50}
            min={0}
            onChange={(shadowBlur) => onUpdate({ shadowBlur })}
            value={layer.shadowBlur}
          />
        </div>
        <div className="mt-2 flex gap-2">
          <LabeledSlider
            label="Offset X"
            max={50}
            min={-50}
            onChange={(shadowOffsetX) => onUpdate({ shadowOffsetX })}
            value={layer.shadowOffsetX}
          />
          <LabeledSlider
            label="Offset Y"
            max={50}
            min={-50}
            onChange={(shadowOffsetY) => onUpdate({ shadowOffsetY })}
            value={layer.shadowOffsetY}
          />
        </div>
      </EffectSection>

      <EffectSection title="Glow">
        <div className="flex gap-2">
          <Field className="flex-1" label="Color">
            <ColorField
              emptyValue="#ffffff00"
              onChange={(glowColor) => onUpdate({ glowColor })}
              value={layer.glowColor}
            />
          </Field>
          <LabeledSlider
            label="Size"
            max={30}
            min={0}
            onChange={(glowSize) => onUpdate({ glowSize })}
            value={layer.glowSize ?? 0}
          />
        </div>
      </EffectSection>
    </>
  );
}
