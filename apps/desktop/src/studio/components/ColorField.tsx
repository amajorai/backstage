import { useId } from "react";
import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerContent,
  ColorPickerEyeDropper,
  ColorPickerHueSlider,
  ColorPickerInput,
  ColorPickerTrigger,
} from "@/components/ui/color-picker";
import { useHistoryTransaction } from "@/studio/components/use-history-transaction";

interface ColorFieldProps {
  label: string;
  value: string;
  onChange: (color: string) => void;
  historyLabel: string;
}

/**
 * Color swatch with the app's picker. Everything picked while the popover is
 * open becomes ONE undo entry.
 */
export const ColorField = ({
  label,
  value,
  onChange,
  historyLabel,
}: ColorFieldProps) => {
  const labelId = useId();
  const { start, finish } = useHistoryTransaction(historyLabel);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="text-muted-foreground text-xs" id={labelId}>
        {label}
      </span>
      <ColorPicker
        onOpenChange={(open) => {
          if (open) {
            start();
          } else {
            finish();
          }
        }}
        onValueChange={onChange}
        value={value}
      >
        <ColorPickerTrigger
          aria-label={`${label}: ${value}`}
          className="w-full justify-start gap-2 px-2 text-left font-normal"
          size="sm"
        >
          <span
            aria-hidden="true"
            className="size-4 shrink-0 rounded border border-border"
            style={{ backgroundColor: value }}
          />
          <span className="truncate text-xs">{value}</span>
        </ColorPickerTrigger>
        <ColorPickerContent>
          <ColorPickerArea className="h-40 w-full rounded-md border" />
          <ColorPickerHueSlider />
          <div className="flex items-center gap-2">
            <ColorPickerInput />
            <ColorPickerEyeDropper />
          </div>
        </ColorPickerContent>
      </ColorPicker>
    </div>
  );
};
