import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import {
  getProvider,
  type ProviderCapability,
} from "@/lib/ai-providers/catalog";
import { modelsWith } from "@/lib/ai-providers/model-lists";
import { isComposing } from "@/lib/shortcut-match";
import { click as playClick } from "@/lib/sounds";
import { useAiSettingsStore } from "@/stores/use-ai-settings-store";
import {
  modelsForProvider,
  useProviderModelsStore,
} from "@/stores/use-provider-models-store";

export interface ModelSelectProps {
  capability: ProviderCapability;
  onChange: (modelId: string) => void;
  providerId: string;
  value: string;
}

/** The models of one provider that can do `capability`, with a refresh, or a text box when there is no list. */
export function ModelSelect({
  providerId,
  capability,
  value,
  onChange,
}: ModelSelectProps) {
  const lists = useProviderModelsStore((s) => s.lists);
  const loading = useProviderModelsStore((s) => s.loading[providerId]);
  const refresh = useProviderModelsStore((s) => s.refresh);
  const endpoints = useAiSettingsStore((s) => s.settings.endpoints);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const models = modelsWith(modelsForProvider(lists, providerId), capability);
  const refreshButton = (
    <Button
      aria-label="Refresh model list"
      disabled={loading}
      onClick={() => {
        playClick();
        refresh(providerId, endpoints);
      }}
      size="icon-sm"
      variant="ghost"
    >
      <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
    </Button>
  );

  // Without a list the name stays a text box, also once one is saved: a list
  // with only the saved name in it would leave no way to change it.
  if (models.length === 0) {
    return (
      <div className="flex items-center gap-1">
        <Input
          aria-label="Model or deployment name"
          className="h-8 w-48"
          onBlur={() => {
            const name = draft.trim();
            if (!name) {
              setDraft(value);
            } else if (name !== value) {
              onChange(name);
            }
          }}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !isComposing(e) && draft.trim()) {
              onChange(draft.trim());
            }
          }}
          placeholder="Model name"
          value={draft}
        />
        {getProvider(providerId)?.modelList !== "static" && refreshButton}
      </div>
    );
  }

  const options =
    value && !models.some((entry) => entry.id === value)
      ? [{ id: value, name: value }, ...models]
      : models;

  return (
    <div className="flex items-center gap-1">
      <Select
        onValueChange={(next) => {
          if (typeof next === "string" && next) {
            onChange(next);
          }
        }}
        value={value}
      >
        <SelectTrigger aria-label="Model" className="w-60" size="sm">
          <SelectValue>
            {options.find((entry) => entry.id === value)?.name ??
              "Pick a model"}
          </SelectValue>
        </SelectTrigger>
        <SelectContent className="w-auto min-w-(--anchor-width) max-w-96">
          {options.map((entry) => (
            <SelectItem key={entry.id} value={entry.id}>
              {entry.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {refreshButton}
    </div>
  );
}
