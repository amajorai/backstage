import { Switch } from "@repo/ui/switch";
import { useId } from "react";
import * as sounds from "@/lib/sounds";

interface SwitchFieldProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  description?: string;
}

export const SwitchField = ({
  label,
  checked,
  onChange,
  disabled = false,
  description,
}: SwitchFieldProps) => {
  const labelId = useId();
  const descriptionId = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 flex-col">
        <span className="text-xs" id={labelId}>
          {label}
        </span>
        {description ? (
          <span
            className="text-[11px] text-muted-foreground"
            id={descriptionId}
          >
            {description}
          </span>
        ) : null}
      </div>
      <Switch
        aria-describedby={description ? descriptionId : undefined}
        aria-labelledby={labelId}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => {
          if (next) {
            sounds.switchOn();
          } else {
            sounds.switchOff();
          }
          onChange(next);
        }}
        size="sm"
      />
    </div>
  );
};
