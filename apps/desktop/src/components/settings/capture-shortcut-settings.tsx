// The system-wide shortcuts of Settings > Capture: one row per key, with what
// went wrong when another app holds it.

import { Button } from "@repo/ui/button";
import { RotateCcw } from "lucide-react";
import {
  CaptureGroup,
  CaptureRow,
  SwitchRow,
  saveCapture,
} from "@/components/settings/capture-settings-parts";
import { ShortcutField } from "@/components/settings/shortcut-field";
import { click as playClick } from "@/lib/sounds";
import type {
  CaptureSettingsReport,
  CaptureShortcutKey,
} from "@/studio/lib/capture-native";

/** The titles are the ones Rust names in its messages (`capture_keys.rs`). */
const SHORTCUTS: Record<
  CaptureShortcutKey,
  { title: string; description: string }
> = {
  toggleToolbar: {
    title: "Show or hide the toolbar",
    description: "The floating toolbar for recordings and screenshots.",
  },
  record: {
    title: "Record",
    description:
      "Start with the toolbar's choice; during the countdown it cancels, while recording it stops.",
  },
  recordDisplay: {
    title: "Record the display",
    description: "The whole display, at once.",
  },
  recordArea: {
    title: "Record an area",
    description: "Drag the area, change its size, then press Enter.",
  },
  recordWindow: {
    title: "Record a window",
    description: "Click the window to record.",
  },
  recordLastArea: {
    title: "Record the last area again",
    description: "Start at once with the area of your last recording.",
  },
  pauseRecording: {
    title: "Pause or resume the recording",
    description: "The paused time is left out of the video.",
  },
  stopRecording: {
    title: "Stop the recording",
    description: "Save it and open it in the video editor.",
  },
  cancelRecording: {
    title: "Delete the recording",
    description: "The toolbar asks first.",
  },
  screenshotArea: {
    title: "Screenshot of an area",
    description:
      "Freeze the screen, then pick a window, drag an area or press Space for the whole display.",
  },
  screenshotDisplay: {
    title: "Screenshot of the display",
    description: "Save the display under the pointer at once.",
  },
  screenshotWindow: {
    title: "Screenshot of a window",
    description: "Freeze the screen, then click the window.",
  },
  screenshotLastArea: {
    title: "Screenshot of the last area again",
    description: "Save the same area as last time at once.",
  },
};

const GROUPS: {
  title: string;
  description?: string;
  keys: CaptureShortcutKey[];
}[] = [
  {
    title: "Record",
    keys: [
      "toggleToolbar",
      "record",
      "recordDisplay",
      "recordArea",
      "recordWindow",
      "recordLastArea",
    ],
  },
  {
    title: "While you record",
    description: "Backstage holds these keys only while a recording runs.",
    keys: ["pauseRecording", "stopRecording", "cancelRecording"],
  },
  {
    title: "Screenshots",
    keys: [
      "screenshotArea",
      "screenshotDisplay",
      "screenshotWindow",
      "screenshotLastArea",
    ],
  },
];

/** Windows can be picked only where the system lists them. */
const WINDOW_KEYS: readonly CaptureShortcutKey[] = [
  "recordWindow",
  "screenshotWindow",
];

/** Why a shortcut that is set does not work, or null. */
const problemOf = (
  report: CaptureSettingsReport,
  key: CaptureShortcutKey
): string | null => {
  const { settings, availability } = report;
  const state = availability[key];
  if (!(settings.shortcutsEnabled && settings.shortcuts[key])) {
    return null;
  }
  return state.available
    ? null
    : (state.error ?? `${state.label} could not be registered.`);
};

const ShortcutRow = ({
  report,
  saving,
  shortcutKey,
}: {
  report: CaptureSettingsReport;
  saving: boolean;
  shortcutKey: CaptureShortcutKey;
}) => {
  const { settings } = report;
  const { title, description } = SHORTCUTS[shortcutKey];
  const problem = problemOf(report, shortcutKey);
  return (
    <CaptureRow
      below={
        problem ? (
          <p className="mt-2 text-destructive text-xs" role="alert">
            {problem}
          </p>
        ) : null
      }
      description={description}
      title={title}
    >
      <ShortcutField
        disabled={!settings.shortcutsEnabled || saving}
        invalid={problem !== null}
        label={title}
        onChange={(shortcut) =>
          saveCapture({
            shortcuts: { ...settings.shortcuts, [shortcutKey]: shortcut },
          })
        }
        value={settings.shortcuts[shortcutKey]}
      />
    </CaptureRow>
  );
};

export const CaptureShortcutSettings = ({
  report,
  saving,
}: {
  report: CaptureSettingsReport;
  saving: boolean;
}) => (
  <>
    <SwitchRow
      checked={report.settings.shortcutsEnabled}
      description="Take screenshots and record from any app, even when no Backstage window is open."
      disabled={saving}
      onChange={(shortcutsEnabled) => saveCapture({ shortcutsEnabled })}
      title="Global shortcuts"
    />
    {GROUPS.map((group) => (
      <CaptureGroup
        description={group.description}
        key={group.title}
        title={group.title}
      >
        {group.keys
          .filter((key) => report.windowCapture || !WINDOW_KEYS.includes(key))
          .map((key) => (
            <ShortcutRow
              key={key}
              report={report}
              saving={saving}
              shortcutKey={key}
            />
          ))}
      </CaptureGroup>
    ))}
    <div className="flex justify-end">
      <Button
        disabled={saving}
        onClick={() => {
          playClick();
          saveCapture({
            shortcutsEnabled: report.defaults.shortcutsEnabled,
            shortcuts: report.defaults.shortcuts,
          });
        }}
        size="sm"
        variant="ghost"
      >
        <RotateCcw />
        Reset shortcuts to defaults
      </Button>
    </div>
  </>
);
