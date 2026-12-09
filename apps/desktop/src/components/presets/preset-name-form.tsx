import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import { Check, X } from "lucide-react";
import { useState } from "react";
import { MAX_PRESET_NAME_LENGTH } from "@/lib/presets/preset-collection";

interface PresetNameFormProps {
  /** The name the field starts with, selected so typing replaces it. */
  initialName: string;
  /** Accessible name of the field, for example "Name of the new layout". */
  label: string;
  /** Label of the confirm button. */
  submitLabel: string;
  disabled?: boolean;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}

/** One-line name field: Enter or the check button confirms, Escape cancels. */
export const PresetNameForm = ({
  initialName,
  label,
  submitLabel,
  disabled = false,
  onSubmit,
  onCancel,
}: PresetNameFormProps) => {
  const [name, setName] = useState(initialName);
  const empty = name.trim().length === 0;

  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        if (!(empty || disabled)) {
          onSubmit(name.trim());
        }
      }}
    >
      <Input
        aria-label={label}
        autoFocus
        className="h-8 flex-1 text-[13px]"
        disabled={disabled}
        maxLength={MAX_PRESET_NAME_LENGTH}
        onChange={(event) => setName(event.target.value)}
        onFocus={(event) => event.target.select()}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
        value={name}
      />
      <Button
        aria-label={submitLabel}
        disabled={empty || disabled}
        size="icon-sm"
        title={submitLabel}
        type="submit"
        variant="ghost"
      >
        <Check />
      </Button>
      <Button
        aria-label="Cancel"
        disabled={disabled}
        onClick={onCancel}
        size="icon-sm"
        title="Cancel"
        type="button"
        variant="ghost"
      >
        <X />
      </Button>
    </form>
  );
};
