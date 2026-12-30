import { AgentPolicySettings } from "@/components/settings/agent-policy-settings";
import { AiSettings, AiSettingsGate } from "@/components/settings/ai-settings";
import { CaptureSettings } from "@/components/settings/capture-settings";
import {
  ExploreSettings,
  GeneralSettings,
  PrivacySettings,
} from "@/components/settings/general-settings";
import { LocalAiSettings } from "@/components/settings/local-ai-settings";
import { McpBridgeSettings } from "@/components/settings/mcp-bridge-settings";
import { StorageSettings } from "@/components/settings/storage-settings";
import { UpdateSettings } from "@/components/settings/update-settings";
import { RELEASE_FEATURES } from "@/lib/release-features";
import type { SettingsTabId } from "@/lib/settings-tabs";

interface SettingsSectionProps {
  tab: SettingsTabId;
  /** True while a backup is written or read: Settings must stay open. */
  onBusyChange: (busy: boolean) => void;
}

/**
 * What one tab of the Settings dialog shows. The dialog itself, with its tab
 * list, is `settings/settings-dialog.tsx`.
 */
export function SettingsSection({ tab, onBusyChange }: SettingsSectionProps) {
  switch (tab) {
    case "general":
      return <GeneralSettings />;
    case "capture":
      return <CaptureSettings />;
    case "discovery":
      return <ExploreSettings />;
    case "ai":
      return (
        <AiSettingsGate>
          <AiSettings />
        </AiSettingsGate>
      );
    case "local-ai":
      return <LocalAiSettings />;
    case "mcp-bridge":
      return RELEASE_FEATURES.mcpBridge ? <McpBridgeSettings /> : null;
    case "agent-policy":
      return RELEASE_FEATURES.assistant || RELEASE_FEATURES.mcpBridge ? (
        <AgentPolicySettings />
      ) : null;
    case "storage":
      return <StorageSettings onTransferChange={onBusyChange} />;
    case "privacy":
      return <PrivacySettings />;
    case "updates":
      return <UpdateSettings />;
    default:
      return null;
  }
}
