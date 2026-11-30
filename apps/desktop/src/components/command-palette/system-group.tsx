import {
  BellIcon,
  DownloadIcon,
  FlaskConicalIcon,
  HistoryIcon,
  Loader2Icon,
  RefreshCwIcon,
  RotateCcwIcon,
  UploadIcon,
  Volume2Icon,
} from "lucide-react";
import type { ReactNode } from "react";
import { sileo } from "sileo";
import { checkForUpdate, useUpdateStore } from "@/hooks/use-app-updater";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import type { PaletteActions, RunCommand } from "./palette-commands";
import {
  PaletteGroup,
  PaletteItem,
  RowHint,
  StateBadge,
} from "./palette-items";

type AppSettingsState = ReturnType<typeof useAppSettingsStore.getState>;

type SettingToggle = {
  value: string;
  label: string;
  icon: ReactNode;
  keywords: string[];
  read: (s: AppSettingsState) => boolean;
  write: (s: AppSettingsState) => (enabled: boolean) => Promise<void>;
};

const SETTING_TOGGLES: SettingToggle[] = [
  {
    value: "toggle-auto-updates",
    label: "Auto Updates",
    icon: <BellIcon />,
    keywords: ["auto", "automatic", "updates", "notify"],
    read: (s) => s.autoCheckForUpdates,
    write: (s) => s.setAutoCheckForUpdates,
  },
  {
    value: "toggle-experimental",
    label: "Experimental Features",
    icon: <FlaskConicalIcon />,
    keywords: ["experimental", "beta", "features", "labs", "preview"],
    read: (s) => s.experimentalFeaturesEnabled,
    write: (s) => s.setExperimentalFeaturesEnabled,
  },
  {
    value: "toggle-search-history",
    label: "Search History",
    icon: <HistoryIcon />,
    keywords: ["search", "history", "save", "privacy"],
    read: (s) => s.saveSearchHistory,
    write: (s) => s.setSaveSearchHistory,
  },
  {
    value: "toggle-sounds",
    label: "Sound Effects",
    icon: <Volume2Icon />,
    keywords: ["sound", "audio", "effects", "mute", "sfx"],
    read: (s) => s.soundsEnabled,
    write: (s) => s.setSoundsEnabled,
  },
];

/** Backup lives in Settings > Storage; these rows open Settings. */
const BACKUP_LINKS = [
  {
    value: "export-backup",
    label: "Export Backup",
    icon: <DownloadIcon />,
    keywords: ["export", "backup", "save", "zip", "storage"],
  },
  {
    value: "import-backup",
    label: "Import Backup",
    icon: <UploadIcon />,
    keywords: ["import", "backup", "restore", "zip", "storage"],
  },
];

/** A setting switch with its On/Off badge; selecting it flips the setting. */
function SettingToggleItem({
  toggle,
  run,
}: {
  toggle: SettingToggle;
  run: RunCommand;
}) {
  const enabled = useAppSettingsStore(toggle.read);
  const setEnabled = useAppSettingsStore(toggle.write);
  const { read: _read, write: _write, ...row } = toggle;
  return (
    <PaletteItem
      command={{
        ...row,
        suffix: <StateBadge enabled={enabled} />,
        onSelect: () =>
          run(() => {
            setEnabled(!enabled).then(() => {
              sileo.success({
                title: `${toggle.label}: ${enabled ? "Off" : "On"}`,
              });
            });
          }),
      }}
    />
  );
}

/** Updates, setting switches, onboarding reset and backup shortcuts. */
export function SystemGroup({
  actions,
  run,
}: {
  actions: PaletteActions;
  run: RunCommand;
}) {
  const checking = useUpdateStore((s) => s.checking);
  const setOnboardingCompleted = useAppSettingsStore(
    (s) => s.setOnboardingCompleted
  );

  return (
    <PaletteGroup heading="System">
      <PaletteItem
        command={{
          value: "check-updates",
          label: "Check for Updates",
          icon: checking ? (
            <Loader2Icon className="animate-spin" />
          ) : (
            <RefreshCwIcon />
          ),
          keywords: ["check", "update", "version", "upgrade", "new version"],
          onSelect: () => run(checkForUpdate),
        }}
      />
      {SETTING_TOGGLES.map((toggle) => (
        <SettingToggleItem key={toggle.value} run={run} toggle={toggle} />
      ))}
      <PaletteItem
        command={{
          value: "reset-onboarding",
          label: "Reset Onboarding",
          icon: <RotateCcwIcon />,
          keywords: [
            "reset",
            "onboarding",
            "tutorial",
            "restart",
            "walkthrough",
          ],
          onSelect: () =>
            run(() => {
              setOnboardingCompleted(false).then(() => {
                sileo.success({ title: "Onboarding reset" });
              });
            }),
        }}
      />
      {BACKUP_LINKS.map((link) => (
        <PaletteItem
          command={{
            ...link,
            suffix: <RowHint>Settings → Storage</RowHint>,
            onSelect: () => run(() => actions.onPageChange("settings")),
          }}
          key={link.value}
        />
      ))}
    </PaletteGroup>
  );
}
