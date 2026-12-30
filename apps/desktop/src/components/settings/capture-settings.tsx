// Settings > Capture: running without a window, the system-wide capture
// shortcuts and the screenshot options. Everything but the display is saved in
// Rust with `studio_capture_settings_set`, which registers the shortcuts again
// and reports any that failed.

import { Button } from "@repo/ui/button";
import { FolderOpen } from "lucide-react";
import { useEffect } from "react";
import {
  CaptureBackgroundSettings,
  CaptureDisplaySetting,
} from "@/components/settings/capture-background-settings";
import {
  CaptureGroup,
  CaptureRow,
  SwitchRow,
  saveCapture,
} from "@/components/settings/capture-settings-parts";
import { CaptureShortcutSettings } from "@/components/settings/capture-shortcut-settings";
import { pickFolder } from "@/lib/pick-folder";
import { click as playClick } from "@/lib/sounds";
import { useCaptureSettingsStore } from "@/studio/capture-bridge/capture-settings-store";
import type { CaptureSettingsReport } from "@/studio/lib/capture-native";

const chooseFolder = async ({
  settings,
  defaultFolder,
}: CaptureSettingsReport): Promise<void> => {
  const folder = await pickFolder({
    defaultPath: settings.saveFolder ?? defaultFolder,
    title: "Save screenshots in",
  });
  if (typeof folder === "string") {
    saveCapture({ saveFolder: folder });
  }
};

/** What happens with a capture: hidden toolbar, clipboard, preview, folder. */
const CaptureOutput = ({
  report,
  saving,
}: {
  report: CaptureSettingsReport;
  saving: boolean;
}) => {
  const { settings, defaultFolder } = report;
  return (
    <CaptureGroup title="Options">
      <SwitchRow
        checked={settings.hideFromCapture}
        description="Keep the toolbar and the selection out of your recordings and screenshots."
        disabled={saving}
        onChange={(hideFromCapture) => saveCapture({ hideFromCapture })}
        title="Hide the toolbar from captures"
      />
      <SwitchRow
        checked={settings.copyToClipboard}
        description="Every new screenshot is ready to paste."
        disabled={saving}
        onChange={(copyToClipboard) => saveCapture({ copyToClipboard })}
        title="Copy screenshots to the clipboard"
      />
      <SwitchRow
        checked={settings.showPreview}
        description="A small card with Copy, Edit and Show in folder, for 8 seconds."
        disabled={saving}
        onChange={(showPreview) => saveCapture({ showPreview })}
        title="Show a preview after a screenshot"
      />
      <CaptureRow
        description={settings.saveFolder ?? defaultFolder}
        title="Save screenshots in"
      >
        <Button
          disabled={saving}
          onClick={() => {
            playClick();
            chooseFolder(report).catch(() => undefined);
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
            saveCapture({ saveFolder: null });
          }}
          size="sm"
          title={`Back to ${defaultFolder}`}
          variant="ghost"
        >
          Reset
        </Button>
      </CaptureRow>
    </CaptureGroup>
  );
};

/** Background, shortcuts and screenshot options of the capture toolbar. */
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

  return (
    <div className="space-y-4">
      {error ? (
        <p className="px-2 text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}
      {report ? (
        <>
          <div className="space-y-2">
            <CaptureBackgroundSettings report={report} saving={saving} />
            <CaptureDisplaySetting />
          </div>
          <CaptureShortcutSettings report={report} saving={saving} />
          <CaptureOutput report={report} saving={saving} />
        </>
      ) : null}
      {report || error ? null : (
        <p className="px-2 text-muted-foreground text-sm">Loading</p>
      )}
    </div>
  );
}
