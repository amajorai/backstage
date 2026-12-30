// What the sections of Settings > Capture share: a row, a row with a switch,
// a group with a heading, and saving one changed setting.

import { Switch } from "@repo/ui/switch";
import type { ReactNode } from "react";
import { switchOff, switchOn } from "@/lib/sounds";
import { useCaptureSettingsStore } from "@/studio/capture-bridge/capture-settings-store";
import type { CaptureSettings } from "@/studio/lib/capture-native";

/** Saves a change over the settings as they are now. */
export const saveCapture = (patch: Partial<CaptureSettings>): void => {
  const { report, save } = useCaptureSettingsStore.getState();
  if (report) {
    save({ ...report.settings, ...patch }).catch(() => undefined);
  }
};

export const CaptureRow = ({
  title,
  description,
  children,
  below,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  below?: ReactNode;
}) => (
  <div className="rounded-xl bg-[var(--bs-glass-solid)] px-4 py-2.5">
    <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
      <div className="min-w-[min(14rem,100%)] flex-1">
        <p className="font-medium text-sm">{title}</p>
        {description ? (
          <p className="mt-0.5 break-words text-muted-foreground text-xs leading-snug">
            {description}
          </p>
        ) : null}
      </div>
      <div className="flex max-w-full shrink-0 items-center gap-2">
        {children}
      </div>
    </div>
    {below}
  </div>
);

export const SwitchRow = ({
  title,
  description,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) => (
  // Title and switch stay on one line, also on a phone.
  <div className="flex items-center justify-between rounded-xl bg-[var(--bs-glass-solid)] px-4 py-2.5">
    <div className="min-w-0 flex-1 pr-4">
      <p className="font-medium text-sm">{title}</p>
      <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
        {description}
      </p>
    </div>
    <Switch
      aria-label={title}
      checked={checked}
      disabled={disabled}
      onCheckedChange={(on) => {
        if (on) {
          switchOn();
        } else {
          switchOff();
        }
        onChange(on);
      }}
    />
  </div>
);

export const CaptureGroup = ({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) => (
  <section className="space-y-2">
    <div className="px-2">
      <h3 className="font-medium text-muted-foreground text-xs">{title}</h3>
      {description ? (
        <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
          {description}
        </p>
      ) : null}
    </div>
    {children}
  </section>
);
