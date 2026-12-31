import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Input } from "@repo/ui/input";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "@yusufceng1z/ding-react";
import { Check, ExternalLink, Loader2, PlugZap } from "lucide-react";
import { useEffect, useState } from "react";
import type { ProviderDefinition } from "@/lib/ai-providers/catalog";
import { allowCustomEndpoint } from "@/lib/ai-providers/custom-endpoint";
import {
  listProviderModels,
  type ModelListResult,
} from "@/lib/ai-providers/fetch-models";
import { setProviderKey } from "@/lib/ai-providers/keys";
import { resolveBaseUrl } from "@/lib/ai-providers/sdk";
import type { ProviderEndpoints } from "@/lib/ai-providers/settings";
import { messageOf } from "@/lib/error-message";
import { isComposing } from "@/lib/shortcut-match";
import {
  click as playClick,
  dialogClose as playDialogClose,
  dialogOpen as playDialogOpen,
  success as playSuccess,
} from "@/lib/sounds";
import { useAiSettingsStore } from "@/stores/use-ai-settings-store";
import { useProviderModelsStore } from "@/stores/use-provider-models-store";

interface ProviderKeyDialogProps {
  onOpenChange: (open: boolean) => void;
  open: boolean;
  provider: ProviderDefinition | null;
}

/** The endpoints with the typed value; an empty one is not set up. */
export const withEndpoint = (
  provider: ProviderDefinition,
  endpoints: ProviderEndpoints,
  value: string
): ProviderEndpoints => {
  const trimmed = value.trim();
  switch (provider.endpointField?.id) {
    case "resourceName":
      return {
        ...endpoints,
        azure: trimmed ? { resourceName: trimmed } : undefined,
      };
    case "region":
      return {
        ...endpoints,
        bedrock: trimmed ? { region: trimmed } : undefined,
      };
    case "baseUrl":
      return {
        ...endpoints,
        custom: trimmed ? { baseUrl: trimmed } : undefined,
      };
    default:
      return endpoints;
  }
};

const currentEndpointValue = (
  provider: ProviderDefinition,
  endpoints: ProviderEndpoints
): string => {
  switch (provider.endpointField?.id) {
    case "resourceName":
      return endpoints.azure?.resourceName ?? "";
    case "region":
      return endpoints.bedrock?.region ?? "";
    case "baseUrl":
      return endpoints.custom?.baseUrl ?? "";
    default:
      return "";
  }
};

const describeResult = (result: ModelListResult): string => {
  if (result.source === "live") {
    return `Connected. ${result.models.length} model${result.models.length === 1 ? "" : "s"} available.`;
  }
  return (
    result.error ??
    "This provider has no model list. Its known models are shown."
  );
};

/**
 * One dialog per provider: a test that ends after the user went on to
 * another provider must not show its result there.
 */
export function ProviderKeyDialog(props: ProviderKeyDialogProps) {
  return <KeyDialog key={props.provider?.id} {...props} />;
}

/**
 * Add or replace a provider's key (masked), fill in the endpoint some
 * providers need, and test it by reading the model list. The key stays in
 * this dialog's state until Save hands it to secure storage.
 */
function KeyDialog({ open, onOpenChange, provider }: ProviderKeyDialogProps) {
  const endpoints = useAiSettingsStore((s) => s.settings.endpoints);
  const setEndpoints = useAiSettingsStore((s) => s.setEndpoints);
  const keyAdded = useAiSettingsStore((s) => s.keyAdded);
  const remember = useProviderModelsStore((s) => s.remember);

  const [apiKey, setApiKey] = useState("");
  const [endpointValue, setEndpointValue] = useState("");
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<ModelListResult | null>(null);

  useEffect(() => {
    if (open && provider) {
      setApiKey("");
      setTestResult(null);
      // Read once: saving the endpoint must not clear a key that failed.
      const saved = useAiSettingsStore.getState().settings.endpoints;
      setEndpointValue(currentEndpointValue(provider, saved));
    }
  }, [open, provider]);

  if (!provider) {
    return null;
  }

  const isLocal = provider.authKind === "local";
  const keyOptional = provider.id === "custom";
  const draftEndpoints = withEndpoint(provider, endpoints, endpointValue);
  const baseUrl = resolveBaseUrl(provider, draftEndpoints);
  const canTest = baseUrl !== null && (isLocal || keyOptional || apiKey.trim());
  const canSave =
    baseUrl !== null && (isLocal || keyOptional || apiKey.trim().length > 0);

  /** A custom endpoint is confirmed in a native dialog before anything is sent to it. */
  const checkCustomEndpoint = async (): Promise<boolean> => {
    if (provider.id !== "custom" || !baseUrl) {
      return true;
    }
    const verdict = await allowCustomEndpoint(baseUrl);
    if (!verdict.ok) {
      toast.error(verdict.reason);
      return false;
    }
    return true;
  };

  const handleTest = async () => {
    if (!baseUrl) {
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      if (!(await checkCustomEndpoint())) {
        return;
      }
      const result = await listProviderModels({
        provider,
        baseUrl,
        apiKey: apiKey.trim() || null,
      });
      setTestResult(result);
      if (result.source === "live") {
        playSuccess();
        remember(provider.id, result);
      }
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (!(await checkCustomEndpoint())) {
        return;
      }
      if (provider.endpointField) {
        await setEndpoints(draftEndpoints);
      }
      if (apiKey.trim()) {
        await setProviderKey(provider.id, apiKey.trim());
      }
      setApiKey("");
      await keyAdded(provider.id);
      playSuccess();
      toast.success(`${provider.name} connected`);
      onOpenChange(false);
    } catch (error) {
      toast.error(`Could not save the ${provider.name} key`, {
        description: messageOf(error),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Credenza
      onOpenChange={(next) => {
        if (!next) {
          setApiKey("");
        }
        next ? playDialogOpen() : playDialogClose();
        onOpenChange(next);
      }}
      open={open}
    >
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle>
            {isLocal ? `Connect ${provider.name}` : `${provider.name} key`}
          </CredenzaTitle>
        </CredenzaHeader>
        <div className="space-y-3">
          <p className="text-muted-foreground text-sm">
            {provider.description}.{" "}
            {isLocal
              ? `Start ${provider.name} on this computer, then test the connection.`
              : "The key is stored in your system's secure storage and only sent to this provider."}
          </p>
          {provider.endpointField && (
            <div className="space-y-1">
              <label
                className="pl-1 font-medium text-xs"
                htmlFor="provider-endpoint"
              >
                {provider.endpointField.label}
              </label>
              <Input
                id="provider-endpoint"
                onChange={(e) => setEndpointValue(e.target.value)}
                placeholder={provider.endpointField.placeholder}
                value={endpointValue}
              />
              <p className="pl-1 text-muted-foreground text-xs">
                {provider.endpointField.help}
              </p>
            </div>
          )}
          {!isLocal && (
            <div className="space-y-1">
              <label
                className="pl-1 font-medium text-xs"
                htmlFor="provider-key"
              >
                API key{keyOptional ? " (optional)" : ""}
              </label>
              <Input
                autoComplete="off"
                id="provider-key"
                onChange={(e) => setApiKey(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !isComposing(e) &&
                    canSave &&
                    !saving
                  ) {
                    handleSave();
                  }
                }}
                placeholder="Paste your key"
                spellCheck={false}
                type="password"
                value={apiKey}
              />
            </div>
          )}
          {provider.keyUrl && (
            <button
              className="inline-flex items-center gap-1 pl-1 text-muted-foreground text-xs hover:text-foreground hover:underline"
              onClick={() => {
                playClick();
                if (provider.keyUrl) {
                  openUrl(provider.keyUrl);
                }
              }}
              type="button"
            >
              <ExternalLink className="size-3" />
              Get a key
            </button>
          )}
          {testResult && (
            <output
              className={`block rounded-lg px-3 py-2 text-xs ${
                testResult.source === "live"
                  ? "bg-green-500/10 text-green-700 dark:text-green-400"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              <p>{describeResult(testResult)}</p>
              {testResult.models.length > 0 && (
                <p className="mt-1 line-clamp-2 text-muted-foreground">
                  {testResult.models
                    .slice(0, 8)
                    .map((entry) => entry.name)
                    .join(", ")}
                  {testResult.models.length > 8 ? ", and more" : ""}
                </p>
              )}
            </output>
          )}
        </div>
        <CredenzaFooter>
          <Button
            disabled={!canTest || testing}
            onClick={() => {
              playClick();
              handleTest();
            }}
            size="sm"
            variant="ghost"
          >
            {testing ? (
              <Loader2 className="mr-1.5 size-3.5 animate-spin" />
            ) : (
              <PlugZap className="mr-1.5 size-3.5" />
            )}
            Test
          </Button>
          <Button
            disabled={!canSave || saving}
            onClick={() => {
              handleSave();
            }}
            size="sm"
          >
            {saving ? (
              <Loader2 className="mr-1.5 size-3.5 animate-spin" />
            ) : (
              <Check className="mr-1.5 size-3.5" />
            )}
            Save
          </Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}
