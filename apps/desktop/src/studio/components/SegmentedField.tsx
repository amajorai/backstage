import type { ReactNode } from "react";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** Optional icon; the label stays the accessible name. */
  icon?: ReactNode;
}

interface SegmentedFieldProps<T extends string> {
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  /** Show only icons (the label becomes a tooltip and accessible name). */
  iconOnly?: boolean;
  disabled?: boolean;
}

/** A row of toggle buttons for a small set of choices. */
export const SegmentedField = <T extends string>({
  label,
  value,
  options,
  onChange,
  iconOnly = false,
  disabled = false,
}: SegmentedFieldProps<T>) => (
  <fieldset className="flex min-w-0 flex-col gap-2" disabled={disabled}>
    <legend className="mb-2 text-muted-foreground text-xs">{label}</legend>
    <div className="flex flex-wrap gap-1 rounded-2xl bg-muted/60 p-1">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            aria-label={iconOnly ? option.label : undefined}
            aria-pressed={selected}
            className={cn(
              "flex h-7 min-w-0 flex-1 select-none items-center justify-center gap-1 rounded-xl px-2 text-xs transition-colors disabled:opacity-50",
              selected
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
            key={option.value}
            onClick={() => {
              if (!selected) {
                sounds.click();
                onChange(option.value);
              }
            }}
            title={option.label}
            type="button"
          >
            {option.icon}
            {iconOnly ? null : <span className="truncate">{option.label}</span>}
          </button>
        );
      })}
    </div>
  </fieldset>
);
