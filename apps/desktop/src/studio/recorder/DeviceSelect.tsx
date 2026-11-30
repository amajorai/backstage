import { NativeSelect, NativeSelectOption } from "@repo/ui/native-select";
import type { ReactNode } from "react";
import { useId } from "react";
import * as sounds from "@/lib/sounds";
import type { DeviceOption } from "@/studio/recorder/use-media-devices";
import { SYSTEM_DEFAULT_DEVICE } from "@/studio/stores/recorder-store/setup";

/** Select value of "none"; device ids are never this string. */
const NONE_VALUE = "__none__";
/** Select value of the system default device (stored as `SYSTEM_DEFAULT_DEVICE`). */
const DEFAULT_VALUE = "__default__";

interface DeviceSelectProps {
  label: string;
  icon: ReactNode;
  /** null is "none", `SYSTEM_DEFAULT_DEVICE` the system default. */
  value: string | null;
  options: readonly DeviceOption[];
  noneLabel: string;
  defaultLabel: string;
  onChange: (deviceId: string | null) => void;
  disabled?: boolean;
  /** A sentence under the select (why the device could not be opened). */
  error?: string | null;
  children?: ReactNode;
}

const toSelectValue = (
  value: string | null,
  options: readonly DeviceOption[]
): string => {
  if (value === null) {
    return NONE_VALUE;
  }
  if (value === SYSTEM_DEFAULT_DEVICE) {
    return DEFAULT_VALUE;
  }
  // A device that was unplugged shows as the default until one is picked.
  return options.some((option) => option.deviceId === value)
    ? value
    : DEFAULT_VALUE;
};

const fromSelectValue = (value: string): string | null => {
  if (value === NONE_VALUE) {
    return null;
  }
  return value === DEFAULT_VALUE ? SYSTEM_DEFAULT_DEVICE : value;
};

/** Camera or microphone choice: none, the system default, or one device. */
export const DeviceSelect = ({
  label,
  icon,
  value,
  options,
  noneLabel,
  defaultLabel,
  onChange,
  disabled = false,
  error,
  children,
}: DeviceSelectProps) => {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label
        className="flex items-center gap-1.5 text-muted-foreground text-xs"
        htmlFor={id}
      >
        {icon}
        {label}
      </label>
      <NativeSelect
        className="w-full"
        disabled={disabled}
        id={id}
        onChange={(event) => {
          sounds.select();
          onChange(fromSelectValue(event.target.value));
        }}
        size="sm"
        value={toSelectValue(value, options)}
      >
        <NativeSelectOption value={NONE_VALUE}>{noneLabel}</NativeSelectOption>
        <NativeSelectOption value={DEFAULT_VALUE}>
          {defaultLabel}
        </NativeSelectOption>
        {options.map((option) => (
          <NativeSelectOption key={option.deviceId} value={option.deviceId}>
            {option.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {children}
      {error ? (
        <p className="text-destructive text-xs leading-snug" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
};
