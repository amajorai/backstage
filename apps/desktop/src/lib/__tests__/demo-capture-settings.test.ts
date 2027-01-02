import { expect, test } from "bun:test";
import {
  CAPTURE_SHORTCUT_KEYS,
  type CaptureSettingsReport,
} from "@/studio/lib/capture-native";
import { appCommand } from "../../../demo/runtime/commands";

// The live demo answers the app's own commands (demo/runtime/commands.ts). It
// is tested here because the test run and the type check cover `src` only.
test("the demo reports every capture shortcut the app asks for", async () => {
  const report = (await appCommand(
    "studio_capture_settings_get",
    {}
  )) as CaptureSettingsReport;
  for (const key of CAPTURE_SHORTCUT_KEYS) {
    expect(report.availability[key]).toEqual({
      label: report.settings.shortcuts[key],
      available: true,
      error: null,
    });
    expect(report.defaults.shortcuts[key]).not.toBe("");
  }
});
