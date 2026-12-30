// Coding agents that Backstage can start.
import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Frame, FrameHeader, FramePanel } from "@repo/ui/frame";
import { Input } from "@repo/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "@yusufceng1z/ding-react";
import { ExternalLink, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useState } from "react";
import { agentBrand, BrandLogo } from "@/components/brand-logo";
import {
  AGENT_PRESETS,
  type AgentPreset,
  presetForAgent,
  upgradedAdapterArgs,
} from "@/lib/ai-providers/agent-presets";
import {
  click as playClick,
  delete_ as playDelete,
  dialogClose as playDialogClose,
  dialogOpen as playDialogOpen,
  success as playSuccess,
} from "@/lib/sounds";
import {
  type AcpAgent,
  type AcpAgentEnvVar,
  useAppSettingsStore,
} from "@/stores/use-app-settings-store";

function serializeEnvVars(vars: AcpAgentEnvVar[]): string {
  return vars.map((v) => `${v.key}=${v.value}`).join("\n");
}

function parseEnvVars(raw: string): AcpAgentEnvVar[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.includes("="))
    .map((line) => {
      const eqIdx = line.indexOf("=");
      return { key: line.slice(0, eqIdx).trim(), value: line.slice(eqIdx + 1) };
    });
}

const AGENT_KEY_LABELS: Record<"none" | "anthropic" | "openai", string> = {
  none: "No, the agent signs in by itself",
  anthropic: "Yes, my Anthropic key (ANTHROPIC_API_KEY)",
  openai: "Yes, my OpenAI key (OPENAI_API_KEY)",
};

const ARGS_SPLIT = /\s+/;

export function AgentSettings() {
  const { acpAgents, acpTextGenAgentId, setAcpAgents, setAcpTextGenAgentId } =
    useAppSettingsStore();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingAgent, setEditingAgent] = useState<AcpAgent | null>(null);
  const [presetChosen, setPresetChosen] = useState(false);
  const [chosenPreset, setChosenPreset] = useState<AgentPreset | null>(null);
  const [formName, setFormName] = useState("");
  const [formCommand, setFormCommand] = useState("");
  const [formArgs, setFormArgs] = useState("");
  const [formEnvVars, setFormEnvVars] = useState("");
  const [formKey, setFormKey] = useState<"none" | "anthropic" | "openai">(
    "none"
  );

  const resetForm = useCallback(() => {
    setDialogOpen(false);
    setEditingAgent(null);
    setPresetChosen(false);
    setChosenPreset(null);
    setFormName("");
    setFormCommand("");
    setFormArgs("");
    setFormEnvVars("");
    setFormKey("none");
  }, []);

  const openAddDialog = useCallback(() => {
    setEditingAgent(null);
    setPresetChosen(false);
    setChosenPreset(null);
    setFormName("");
    setFormCommand("");
    setFormArgs("");
    setFormEnvVars("");
    setFormKey("none");
    setDialogOpen(true);
  }, []);

  const handleEdit = useCallback((agent: AcpAgent) => {
    setEditingAgent(agent);
    setChosenPreset(presetForAgent(agent) ?? null);
    setFormName(agent.name);
    setFormCommand(agent.command);
    setFormArgs(agent.args.join(" "));
    setFormEnvVars(serializeEnvVars(agent.envVars));
    setFormKey(agent.useBackstageKey ?? "none");
    setDialogOpen(true);
  }, []);

  const handleSave = useCallback(async () => {
    if (!(formName.trim() && formCommand.trim())) {
      toast.error("Name and command are required");
      return;
    }
    const envVars = parseEnvVars(formEnvVars);
    const args = formArgs.trim() ? formArgs.trim().split(ARGS_SPLIT) : [];
    // Only the choice is stored. The key itself is read from secure storage
    // when the agent starts and handed to that process alone.
    const useBackstageKey = formKey === "none" ? undefined : formKey;

    let updated: AcpAgent[];
    if (editingAgent) {
      updated = acpAgents.map((a) =>
        a.id === editingAgent.id
          ? {
              ...a,
              name: formName.trim(),
              command: formCommand.trim(),
              args,
              envVars,
              useBackstageKey,
            }
          : a
      );
    } else {
      const newAgent: AcpAgent = {
        id: crypto.randomUUID(),
        name: formName.trim(),
        command: formCommand.trim(),
        args,
        envVars,
        useBackstageKey,
      };
      updated = [...acpAgents, newAgent];
    }

    await setAcpAgents(updated);
    toast.success(editingAgent ? "Agent updated" : "Agent added");
    resetForm();
  }, [
    formName,
    formCommand,
    formArgs,
    formEnvVars,
    formKey,
    editingAgent,
    acpAgents,
    setAcpAgents,
    resetForm,
  ]);

  const handleDelete = useCallback(
    async (id: string) => {
      await setAcpAgents(acpAgents.filter((a) => a.id !== id));
      if (acpTextGenAgentId === id) {
        await setAcpTextGenAgentId(null);
      }
      toast.success("Agent removed");
    },
    [acpAgents, acpTextGenAgentId, setAcpAgents, setAcpTextGenAgentId]
  );

  const handleUpgrade = useCallback(
    async (agent: AcpAgent) => {
      const args = upgradedAdapterArgs(agent.args);
      if (!args) {
        return;
      }
      await setAcpAgents(
        acpAgents.map((a) => (a.id === agent.id ? { ...a, args } : a))
      );
      toast.success(`${agent.name} now uses the current adapter`);
    },
    [acpAgents, setAcpAgents]
  );

  const applyPreset = useCallback((preset: AgentPreset) => {
    setChosenPreset(preset);
    setFormName(preset.name);
    setFormCommand(preset.command);
    setFormArgs(preset.args.join(" "));
    setFormEnvVars(serializeEnvVars(preset.envVars));
    setFormKey("none");
  }, []);

  return (
    <div className="space-y-4">
      <p className="mb-3 pl-2 font-medium text-muted-foreground text-xs">
        Agents
      </p>

      <Credenza
        onOpenChange={(open) => {
          open ? playDialogOpen() : playDialogClose();
          setDialogOpen(open);
        }}
        open={dialogOpen}
      >
        <CredenzaContent>
          <CredenzaHeader>
            <CredenzaTitle>
              {editingAgent ? "Edit agent" : "Add agent"}
            </CredenzaTitle>
          </CredenzaHeader>

          {editingAgent || presetChosen ? (
            <div className="space-y-3">
              {chosenPreset && (
                <p className="text-muted-foreground text-xs leading-snug">
                  {chosenPreset.signIn}{" "}
                  <button
                    className="inline-flex items-center gap-0.5 text-foreground hover:underline"
                    onClick={() => {
                      playClick();
                      openUrl(chosenPreset.docsUrl);
                    }}
                    type="button"
                  >
                    Docs
                    <ExternalLink className="ml-0.5 size-3" />
                  </button>
                </p>
              )}
              <Input
                className="h-14"
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Name"
                value={formName}
              />
              <Input
                className="h-14"
                onChange={(e) => setFormCommand(e.target.value)}
                placeholder="Command (e.g. claude)"
                value={formCommand}
              />
              <Input
                className="h-14"
                onChange={(e) => setFormArgs(e.target.value)}
                placeholder="Arguments, space-separated (e.g. --acp)"
                value={formArgs}
              />
              <div className="space-y-1">
                <p className="pl-1 font-medium text-xs">
                  Use my API key from Backstage
                </p>
                <Select
                  onValueChange={(v) => {
                    if (v === "none" || v === "anthropic" || v === "openai") {
                      setFormKey(v);
                    }
                  }}
                  value={formKey}
                >
                  <SelectTrigger className="w-full" size="lg">
                    <SelectValue>{AGENT_KEY_LABELS[formKey]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">
                      {AGENT_KEY_LABELS.none}
                    </SelectItem>
                    <SelectItem value="anthropic">
                      {AGENT_KEY_LABELS.anthropic}
                    </SelectItem>
                    <SelectItem value="openai">
                      {AGENT_KEY_LABELS.openai}
                    </SelectItem>
                  </SelectContent>
                </Select>
                <p className="pl-1 text-muted-foreground text-xs leading-snug">
                  For agents built on the Claude Agent SDK or the OpenAI Agents
                  SDK. The key from Settings &gt; AI is given to the agent when
                  it starts and is never saved with the agent.
                </p>
              </div>
              <textarea
                className="w-full resize-none rounded-3xl border border-transparent bg-input/50 px-3 py-3 text-sm placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
                onChange={(e) => setFormEnvVars(e.target.value)}
                placeholder={
                  "Other environment variables, one per line\nNAME=value"
                }
                rows={3}
                value={formEnvVars}
              />
            </div>
          ) : (
            <Select
              onValueChange={(v) => {
                if (v !== "custom") {
                  const preset = AGENT_PRESETS.find((p) => p.name === v);
                  if (preset) {
                    applyPreset(preset);
                  }
                }
                setPresetChosen(true);
              }}
              value=""
            >
              <SelectTrigger className="w-full" size="lg">
                <SelectValue placeholder="Choose a preset or start from scratch…" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="custom">
                  <BrandLogo className="size-5 rounded-md" name={null} />
                  Custom
                </SelectItem>
                {AGENT_PRESETS.map((p) => (
                  <SelectItem key={p.name} value={p.name}>
                    <BrandLogo
                      className="size-5 rounded-md"
                      name={agentBrand(p)}
                    />
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <CredenzaFooter>
            <Button
              onClick={() => {
                playClick();
                resetForm();
              }}
              size="sm"
              variant="ghost"
            >
              Cancel
            </Button>
            {(editingAgent || presetChosen) && (
              <Button
                onClick={() => {
                  playSuccess();
                  handleSave();
                }}
                size="sm"
              >
                Save
              </Button>
            )}
          </CredenzaFooter>
        </CredenzaContent>

        <Frame>
          <FrameHeader className="px-4 py-3">
            <div className="flex items-center gap-2">
              <div className="flex-1 pr-2">
                <p className="font-medium text-sm">ACP agents</p>
                <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
                  Claude Code, Codex, Gemini CLI and others, signed in with your
                  own subscription. Use one for text features above or in the
                  chat panel.
                </p>
              </div>
              <Button
                onClick={() => {
                  playClick();
                  openAddDialog();
                }}
                size="sm"
              >
                + Add agent
              </Button>
            </div>
          </FrameHeader>
          {acpAgents.length === 0 && (
            <FramePanel className="px-4 py-3">
              <p className="text-muted-foreground text-xs">
                No agents configured yet.
              </p>
            </FramePanel>
          )}
          {acpAgents.map((agent) => (
            <FramePanel
              className="flex items-center justify-between px-4 py-3"
              key={agent.id}
            >
              <BrandLogo className="mr-3" name={agentBrand(agent)} />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-sm">{agent.name}</p>
                <p className="truncate text-muted-foreground text-xs">
                  {agent.command} {agent.args.join(" ")}
                  {agent.useBackstageKey
                    ? ` (uses your ${agent.useBackstageKey === "anthropic" ? "Anthropic" : "OpenAI"} key)`
                    : ""}
                </p>
              </div>
              <div className="ml-2 flex shrink-0 items-center gap-1">
                {upgradedAdapterArgs(agent.args) && (
                  <Button
                    onClick={() => {
                      playClick();
                      handleUpgrade(agent);
                    }}
                    size="sm"
                    title="The adapter package was renamed. Switch to the current one."
                    variant="ghost"
                  >
                    <RefreshCw className="mr-1.5 size-3.5" />
                    Update
                  </Button>
                )}
                <Button
                  aria-label={`Edit ${agent.name}`}
                  onClick={() => {
                    playClick();
                    handleEdit(agent);
                  }}
                  size="icon-sm"
                  variant="ghost"
                >
                  <Pencil className="size-4" />
                </Button>
                <Button
                  aria-label={`Remove ${agent.name}`}
                  onClick={() => {
                    playDelete();
                    handleDelete(agent.id);
                  }}
                  size="icon-sm"
                  variant="ghost"
                >
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </div>
            </FramePanel>
          ))}
        </Frame>
      </Credenza>
    </div>
  );
}
