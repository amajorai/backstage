import { Input } from "@repo/ui/input";
import { Slider } from "@repo/ui/slider";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Muted small text used by every field label and value. */
export const FIELD_TEXT_CLASS = "text-muted-foreground text-xs";

interface FieldProps {
  label: ReactNode;
  className?: string;
  children: ReactNode;
}

/** A small label above a control. */
export function Field({ label, className, children }: FieldProps) {
  return (
    <div className={className}>
      <label className={`mb-1 block ${FIELD_TEXT_CLASS}`}>{label}</label>
      {children}
    </div>
  );
}

interface FieldHeaderProps {
  label: ReactNode;
  /** Spacing below the header. */
  className?: string;
  children: ReactNode;
}

/** A label on the left and a value or controls on the right. */
export function FieldHeader({
  label,
  className = "mb-2",
  children,
}: FieldHeaderProps) {
  return (
    <div className={cn(className, "flex items-center justify-between")}>
      <label className={FIELD_TEXT_CLASS}>{label}</label>
      {children}
    </div>
  );
}

interface SliderRangeProps {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
}

interface SliderRowProps extends SliderRangeProps {
  label: ReactNode;
  /** Shown on the right of the label, for example "4px". */
  valueText: ReactNode;
  className?: string;
  headerClassName?: string;
  valueClassName?: string;
}

/** Label and value on one line, a slider below. */
export function SliderRow({
  label,
  valueText,
  className,
  headerClassName,
  valueClassName,
  value,
  onChange,
  min,
  max,
  step = 1,
}: SliderRowProps) {
  return (
    <div className={className}>
      <FieldHeader className={headerClassName} label={label}>
        <span className={cn(FIELD_TEXT_CLASS, valueClassName)}>
          {valueText}
        </span>
      </FieldHeader>
      <Slider
        max={max}
        min={min}
        onValueChange={(next) => onChange(next[0])}
        step={step}
        value={[value]}
      />
    </div>
  );
}

/** Label above, then a slider and a number input side by side. */
export function SliderInputRow({
  label,
  value,
  onChange,
  min,
  max,
}: SliderRangeProps & { label: ReactNode }) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-2">
        <Slider
          className="flex-1"
          max={max}
          min={min}
          onValueChange={(next) => onChange(next[0])}
          step={1}
          value={[value]}
        />
        <Input
          className="h-7 w-14 shrink-0 px-1 text-center text-xs"
          max={max}
          min={min}
          onChange={(event) => onChange(Number(event.target.value) || 0)}
          type="number"
          value={value}
        />
      </div>
    </Field>
  );
}
