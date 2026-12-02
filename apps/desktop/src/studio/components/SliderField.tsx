import { Slider } from "@repo/ui/slider";
import { useEffect, useId } from "react";
import { useHistoryTransaction } from "@/studio/components/use-history-transaction";

interface SliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Text shown next to the label, e.g. `6%` or `1.5x`. */
  format: (value: number) => string;
  /** Called for every change while dragging. */
  onChange: (value: number) => void;
  /** Name of the undo entry the whole drag becomes. */
  historyLabel: string;
  disabled?: boolean;
}

/** Labelled slider that shows its value and makes one undo entry per drag. */
export const SliderField = ({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  historyLabel,
  disabled = false,
}: SliderFieldProps) => {
  const labelId = useId();
  const transaction = useHistoryTransaction(historyLabel);
  const { start, finish } = transaction;

  useEffect(() => {
    // A pointer released outside the slider still ends the drag.
    const onPointerUp = () => finish();
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [finish]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-muted-foreground text-xs" id={labelId}>
          {label}
        </span>
        <output
          aria-labelledby={labelId}
          className="text-muted-foreground text-xs tabular-nums"
        >
          {format(value)}
        </output>
      </div>
      <Slider
        aria-labelledby={labelId}
        disabled={disabled}
        max={max}
        min={min}
        onPointerDownCapture={start}
        onValueChange={(values) => {
          const next = values[0];
          if (typeof next === "number" && next !== value) {
            onChange(next);
          }
        }}
        onValueCommitted={finish}
        step={step}
        value={[value]}
      />
    </div>
  );
};
