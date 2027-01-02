// A labelled menu for one choice, and what every group of fields of a style
// gets: the values and a way to change some of them.

import { NativeSelect, NativeSelectOption } from "@repo/ui/native-select";
import { useId } from "react";
import { click as playClick } from "@/lib/sounds";

export interface PartFieldsProps<T> {
  value: T;
  onChange: (patch: Partial<T>) => void;
}

interface ChoiceFieldProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}

export const ChoiceField = <T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: ChoiceFieldProps<T>) => {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label className="text-muted-foreground text-xs" htmlFor={id}>
        {label}
      </label>
      <NativeSelect
        className="w-full"
        disabled={disabled}
        id={id}
        onChange={(event) => {
          const chosen = options.find(
            (option) => option.value === event.target.value
          );
          if (chosen) {
            playClick();
            onChange(chosen.value);
          }
        }}
        size="sm"
        value={value}
      >
        {options.map((option) => (
          <NativeSelectOption key={option.value} value={option.value}>
            {option.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
};
