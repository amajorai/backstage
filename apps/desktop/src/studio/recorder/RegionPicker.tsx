import { Input } from "@repo/ui/input";
import { NativeSelect, NativeSelectOption } from "@repo/ui/native-select";
import { useId, useState } from "react";
import { isComposing } from "@/lib/shortcut-match";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import type { CaptureDisplay, CaptureTarget } from "@/studio/lib/native";
import {
  clampRegion,
  presetRegion,
  REGION_PRESETS,
  type Rect,
} from "@/studio/recorder/recording-math";

type RegionTarget = Extract<CaptureTarget, { kind: "region" }>;

interface RegionPickerProps {
  displays: readonly CaptureDisplay[];
  value: RegionTarget | null;
  onChange: (target: RegionTarget) => void;
  height?: number;
  disabled?: boolean;
}

interface NumberFieldProps {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  disabled: boolean;
}

/** A pixel field that commits on blur or Enter, so typing "1" of "1280" does not jump. */
const NumberField = ({
  label,
  value,
  onCommit,
  disabled,
}: NumberFieldProps) => {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (): void => {
    if (draft === null) {
      return;
    }
    const parsed = Number(draft);
    setDraft(null);
    if (Number.isFinite(parsed)) {
      onCommit(parsed);
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label
        className="text-[11px] text-muted-foreground uppercase"
        htmlFor={id}
      >
        {label}
      </label>
      <Input
        className="h-8 text-sm tabular-nums"
        disabled={disabled}
        id={id}
        inputMode="numeric"
        onBlur={commit}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !isComposing(event)) {
            commit();
          }
        }}
        type="number"
        value={draft ?? String(value)}
      />
    </div>
  );
};

const RECT_FIELDS: readonly { key: keyof Rect; label: string }[] = [
  { key: "x", label: "X" },
  { key: "y", label: "Y" },
  { key: "width", label: "Width" },
  { key: "height", label: "Height" },
];

/** Default region: a 1280 x 720 area in the middle of the display. */
export const defaultRegionTarget = (display: CaptureDisplay): RegionTarget => ({
  kind: "region",
  displayId: display.id,
  rect: presetRegion("720p", display),
});

/**
 * A region of one display, by numbers and presets. The preview shows where
 * it sits on the display. (Dragging a region on screen is a later task.)
 */
export const RegionPicker = ({
  displays,
  value,
  onChange,
  height = 208,
  disabled = false,
}: RegionPickerProps) => {
  const selectId = useId();
  const display =
    displays.find((item) => item.id === value?.displayId) ??
    displays.find((item) => item.isPrimary) ??
    displays[0];
  if (!display) {
    return null;
  }
  const rect = value?.rect ?? presetRegion("720p", display);
  const setRect = (next: Rect): void =>
    onChange({
      kind: "region",
      displayId: display.id,
      rect: clampRegion(next, display),
    });
  const aspect = display.width / display.height;
  const previewHeight = height - 96;

  return (
    <div className="flex flex-col gap-3">
      <div
        className="flex items-center justify-center rounded-3xl bg-muted/40 p-4"
        style={{ height: previewHeight + 32 }}
      >
        <div
          aria-hidden="true"
          className="relative overflow-hidden rounded-lg border border-border bg-background"
          style={{
            aspectRatio: `${aspect}`,
            width: `min(100%, ${Math.round(previewHeight * aspect)}px)`,
          }}
        >
          <div
            className="absolute rounded-[3px] border-2 border-primary bg-primary/15 transition-all duration-150"
            style={{
              left: `${(rect.x / display.width) * 100}%`,
              top: `${(rect.y / display.height) * 100}%`,
              width: `${(rect.width / display.width) * 100}%`,
              height: `${(rect.height / display.height) * 100}%`,
            }}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        {displays.length > 1 ? (
          <div className="flex min-w-36 flex-col gap-1">
            <label
              className="text-[11px] text-muted-foreground uppercase"
              htmlFor={selectId}
            >
              Display
            </label>
            <NativeSelect
              className="w-full"
              disabled={disabled}
              id={selectId}
              onChange={(event) => {
                const next = displays.find(
                  (item) => item.id === event.target.value
                );
                if (next) {
                  sounds.select();
                  onChange(defaultRegionTarget(next));
                }
              }}
              size="sm"
              value={display.id}
            >
              {displays.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-1 rounded-2xl bg-muted/60 p-1">
          {REGION_PRESETS.map((preset) => {
            const presetRect = presetRegion(preset.id, display);
            const active =
              presetRect.width === rect.width &&
              presetRect.height === rect.height;
            return (
              <button
                aria-pressed={active}
                className={cn(
                  "h-7 rounded-xl px-2.5 text-xs transition-colors disabled:opacity-50",
                  active
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
                disabled={disabled}
                key={preset.id}
                onClick={() => {
                  sounds.click();
                  setRect(presetRect);
                }}
                type="button"
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2">
        {RECT_FIELDS.map((field) => (
          <NumberField
            disabled={disabled}
            key={field.key}
            label={field.label}
            onCommit={(next) => setRect({ ...rect, [field.key]: next })}
            value={rect[field.key]}
          />
        ))}
      </div>
    </div>
  );
};
