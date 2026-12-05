// Settings > General > Capture: the system-wide capture shortcuts and the
// screenshot options. Everything is saved in Rust (`studio_capture_settings_set`),
// which registers the shortcuts again and reports any that failed.

import { Button } from "@repo/ui/button";
import { Switch } from "@repo/ui/switch";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderOpen, RotateCcw } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { ShortcutField } from "@/components/settings/ShortcutField";
import { click as playClick, switchOff, switchOn } from "@/lib/sounds";
import { useCaptureSettingsStore } from "@/studio/capture-bridge/capture-settings-store";
import {
  CAPTURE_SHORTCUT_KEYS,
  type CaptureSettings as CaptureSettingsValue,
  type CaptureShortcutKey,
} from "@/studio/lib/capture-native";

const SHORTCUTS: Record<
  CaptureShortcutKey,
  { title: string; description: string }
> = {
  screenshotArea: {
    title: "Screenshot",
    description:
      "Freeze the screen, then pick a window, drag an area or press Space for the whole display.",
  },
  screenshotDisplay: {
    title: "Screenshot the whole display",
    description: "Save the display under the pointer at once.",
  },
  toggleToolbar: {
    title: "Show or hide the capture toolbar",
    description: "The floating toolbar for recordings and screenshots.",
  },
  record: {
    title: "Record",
    description:
      "Start with the toolbar's choice; during the countdown it cancels, while recording it stops.",
  },
};

const Row = ({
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
  <div className="rounded-lg bg-muted/50 px-4 py-3">
    <div className="flex items-center justify-between">
      <div className="flex-1 pr-4">
        <p className="font-medium text-sm">{title}</p>
        {description ? (
          <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
            {description}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
    {below}
  </div>
);

const switchSound = (on: boolean): void => {
  if (on) {
    switchOn();
  } else {
    switchOff();
  }
};

/** Shortcuts and screenshot options of the capture toolbar. */
export function CaptureSettings() {
  const report = useCaptureSettingsStore((state) => state.report);
  const error = useCaptureSettingsStore((state) => state.error);
  const saving = useCaptureSettingsStore((state) => state.saving);

  useEffect(() => {
    useCaptureSettingsStore
      .getState()
      .load()
      .catch(() => undefined);
  }, []);

  const save = (patch: Partial<CaptureSettingsValue>): void => {
    const current = useCaptureSettingsStore.getState().report?.settings;
    if (current) {
      useCaptureSettingsStore
        .getState()
        .save({ ...current, ...patch })
        .catch(() => undefined);
    }
  };

  const chooseFolder = async (): Promise<void> => {
    const folder = await open({
      directory: true,
      defaultPath: report?.settings.saveFolder ?? report?.defaultFolder,
      title: "Save screenshots in",
    });
    if (typeof folder === "string") {
      save({ saveFolder: folder });
    }
  };

  const settings = report?.settings;
  const shortcutsOn = settings?.shortcutsEnabled ?? false;

  return (
    <div className="space-y-4">
      <p className="pl-2 font-medium text-muted-foreground text-xs">Capture</p>
      {error ? (
        <p className="px-2 text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}
      {settings && report ? (
        <div className="space-y-2">
          <Row
            description="Take screenshots and record from any app, even when Backstage is in the background."
            title="Global shortcuts"
          >
            <Switch
              checked={shortcutsOn}
              disabled={saving}
              onCheckedChange={(on) => {
                switchSound(on);
                save({ shortcutsEnabled: on });
              }}
            />
          </Row>
          {CAPTURE_SHORTCUT_KEYS.map((key) => {
            const availability = report.availability[key];
            const problem =
              shortcutsOn && settings.shortcuts[key] && !availability.available
                ? (availability.error ??
                  `${availability.label} could not be registered.`)
                : null;
            return (
              <Row
                below={
                  problem ? (
                    <p className="mt-2 text-destructive text-xs" role="alert">
                      {problem}
                    </p>
                  ) : null
                }
                description={SHORTCUTS[key].description}
                key={key}
                title={SHORTCUTS[key].title}
              >
                <ShortcutField
                  disabled={!shortcutsOn || saving}
                  invalid={problem !== null}
                  label={SHORTCUTS[key].title}
                  onChange={(shortcut) =>
                    save({
                      shortcuts: { ...settings.shortcuts, [key]: shortcut },
                    })
                  }
                  value={settings.shortcuts[key]}
                />
              </Row>
            );
          })}
          <div className="flex justify-end">
            <Button
              disabled={saving}
              onClick={() => {
                playClick();
                save({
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

          <Row
            description="Keep the toolbar and the selection out of your recordings and screenshots."
            title="Hide the toolbar from captures"
          >
            <Switch
              checked={settings.hideFromCapture}
              disabled={saving}
              onCheckedChange={(on) => {
                switchSound(on);
                save({ hideFromCapture: on });
              }}
            />
          </Row>
          <Row
            description="Every new screenshot is ready to paste."
            title="Copy screenshots to the clipboard"
          >
            <Switch
              checked={settings.copyToClipboard}
              disabled={saving}
              onCheckedChange={(on) => {
                switchSound(on);
                save({ copyToClipboard: on });
              }}
            />
          </Row>
          <Row
            description="A small card with Copy, Edit and Show in folder, for 8 seconds."
            title="Show a preview after a screenshot"
          >
            <Switch
              checked={settings.showPreview}
              disabled={saving}
              onCheckedChange={(on) => {
                switchSound(on);
                save({ showPreview: on });
              }}
            />
          </Row>
          <Row
            description={settings.saveFolder ?? report.defaultFolder}
            title="Save screenshots in"
          >
            <Button
              disabled={saving}
              onClick={() => {
                playClick();
                chooseFolder().catch(() => undefined);
              }}
              size="sm"
              variant="outline"
            >
              <FolderOpen />
              Choose
            </Button>
            <Button
              disabled={saving || settings.saveFolder === null}
              onClick={() => {
                playClick();
                save({ saveFolder: null });
              }}
              size="sm"
              title={`Back to ${report.defaultFolder}`}
              variant="ghost"
            >
              Reset
            </Button>
          </Row>
        </div>
      ) : null}
      {settings || error ? null : (
        <p className="px-2 text-muted-foreground text-sm">Loading</p>
      )}
    </div>
  );
}
