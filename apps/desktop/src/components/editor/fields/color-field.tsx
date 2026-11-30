import { ColorPicker, ColorPickerTrigger } from "@/components/ui/color-picker";
import { ColorPickerPanel } from "@/components/ui/color-picker/panel";
import {
  type SwatchMode,
  swatchStyle,
} from "@/components/ui/color-picker/swatch-style";
import { cn } from "@/lib/utils";
import { Field } from "./field-rows";

interface ColorSwatchProps {
  color: string;
  mode?: SwatchMode;
  className?: string;
}

/** The small color square shown in a color trigger. */
export function ColorSwatch({ color, mode, className }: ColorSwatchProps) {
  return (
    <div
      className={cn("size-4", className, "rounded border border-border")}
      style={swatchStyle(color, mode)}
    />
  );
}

interface ColorFieldProps {
  value: string | undefined;
  onChange: (color: string) => void;
  /**
   * For colors that can be unset: an empty value opens the picker on this
   * color and shows a clear swatch labelled "None".
   */
  emptyValue?: string;
  /** Trigger text; defaults to the color itself. */
  text?: string;
  swatchMode?: SwatchMode;
  swatchClassName?: string;
  textClassName?: string;
  triggerClassName?: string;
}

/** A full-width color trigger (swatch and text) with the standard picker. */
export function ColorField({
  value,
  onChange,
  emptyValue,
  text,
  swatchMode,
  swatchClassName,
  textClassName,
  triggerClassName = "w-full justify-start gap-2 px-2 text-left font-normal",
}: ColorFieldProps) {
  const color = value ?? "";
  const isEmpty = emptyValue !== undefined && !color;
  return (
    <ColorPicker onValueChange={onChange} value={isEmpty ? emptyValue : color}>
      <ColorPickerTrigger className={triggerClassName}>
        <ColorSwatch
          className={swatchClassName}
          color={isEmpty ? "transparent" : color}
          mode={swatchMode}
        />
        <span className={cn("truncate", textClassName)}>
          {isEmpty ? "None" : (text ?? color)}
        </span>
      </ColorPickerTrigger>
      <ColorPickerPanel />
    </ColorPicker>
  );
}

interface FillStrokeFieldsProps {
  fill: string;
  stroke: string | undefined;
  fillLabel: string;
  strokeLabel: string;
  onUpdate: (updates: { fill: string } | { stroke: string }) => void;
}

/** Fill and stroke colors side by side; an unset stroke shows "None". */
export function FillStrokeFields({
  fill,
  stroke,
  fillLabel,
  strokeLabel,
  onUpdate,
}: FillStrokeFieldsProps) {
  return (
    <div className="flex gap-2">
      <Field className="flex-1" label={fillLabel}>
        <ColorField
          onChange={(next) => onUpdate({ fill: next })}
          value={fill}
        />
      </Field>
      <Field className="flex-1" label={strokeLabel}>
        <ColorField
          emptyValue="#00000000"
          onChange={(next) => onUpdate({ stroke: next })}
          value={stroke}
        />
      </Field>
    </div>
  );
}
