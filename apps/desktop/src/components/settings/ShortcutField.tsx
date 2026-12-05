import { useEffect, useState } from "react";
import { shortcutFromKeyEvent, shortcutLabel } from "@/capture/shortcuts";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { isMacPlatform } from "@/studio/recorder/recorder-hotkeys";

interface ShortcutFieldProps {
  /** Plugin syntax; "" is unbound. */
  value: string;
  label: string;
  disabled?: boolean;
  invalid?: boolean;
  onChange: (shortcut: string) => void;
}

/**
 * Records a system-wide shortcut: click, then press the keys. Escape stops
 * without a change, Backspace clears it.
 */
export const ShortcutField = ({
  value,
  label,
  disabled = false,
  invalid = false,
  onChange,
}: ShortcutFieldProps) => {
  const isMac = isMacPlatform();
  const [recording, setRecording] = useState(false);
  const [preview, setPreview] = useState("");
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    if (!recording) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) {
        return;
      }
      const result = shortcutFromKeyEvent(event, isMac);
      switch (result.kind) {
        case "pending":
          setPreview(result.preview);
          setHint(null);
          return;
        case "invalid":
          setHint(result.reason);
          return;
        case "cancel":
          setRecording(false);
          return;
        case "clear":
          setRecording(false);
          onChange("");
          return;
        default:
          setRecording(false);
          playClick();
          onChange(result.shortcut);
      }
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.altKey || event.shiftKey || event.metaKey)) {
        setPreview("");
      }
    };
    // Capture phase: no other shortcut of the app runs while recording.
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [recording, isMac, onChange]);

  useEffect(() => {
    if (!recording) {
      setPreview("");
      setHint(null);
    }
  }, [recording]);

  const shown = shortcutLabel(value, isMac);
  let text = shown || "Not set";
  if (recording) {
    text = preview ? `${preview}+` : "Press the keys";
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        aria-label={`${label}: ${shown || "not set"}. Click to change.`}
        className={cn(
          "flex h-8 min-w-36 items-center justify-center rounded-md border px-3 font-medium text-sm tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
          recording
            ? "border-primary bg-primary/10 text-foreground"
            : "border-border bg-background hover:bg-muted",
          !(recording || shown) && "text-muted-foreground",
          invalid && !recording && "border-destructive/60"
        )}
        disabled={disabled}
        onBlur={() => setRecording(false)}
        onClick={() => {
          playClick();
          setRecording((on) => !on);
        }}
        type="button"
      >
        {text}
      </button>
      {recording ? (
        <p className="max-w-60 text-right text-muted-foreground text-xs">
          {hint ?? "Esc cancels, Backspace clears"}
        </p>
      ) : null}
    </div>
  );
};
