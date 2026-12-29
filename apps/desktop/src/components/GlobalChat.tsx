import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { Bot, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AgentChat } from "@/components/agent-elements/agent-chat";
import { acpPrompt } from "@/lib/acp-client";
import {
  chatStatusFor,
  type SimpleChatMessage,
  toUIMessages,
} from "@/lib/agent-chat-adapter";
import { sendToBackstageAgent } from "@/lib/ai-providers/backstage-agent-runtime";
import { getProvider } from "@/lib/ai-providers/catalog";
import { cn } from "@/lib/utils";
import { useAiSettingsStore } from "@/stores/use-ai-settings-store";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

const BACKSTAGE_AGENT_VALUE = "backstage-agent";

const SYSTEM_PREAMBLE =
  "You are the in-app assistant for Backstage, a desktop thumbnail design app. " +
  "You can control the app for the user through the available tools: navigate between pages, " +
  "create and edit projects, add or modify layers, and more. When the user asks you to do something " +
  "in the app, take the action with the tools rather than only describing it. Keep replies concise.";

/**
 * Chat panel content for the global assistant. Rendered inside a resizable
 * right panel (like the editor's AI/settings panels). Talks to the selected
 * ACP agent (Claude/Gemini/Codex/…), which can drive the app UI via the
 * registered ACP tools. The agent/model is sourced from Settings. The message
 * feed and composer come from the agent-elements library.
 */
export function ChatPanel({ onClose }: { onClose: () => void }) {
  const [messages, setMessages] = useState<SimpleChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  // Each send bumps this; a stopped or superseded turn is discarded on resolve.
  const turnIdRef = useRef(0);
  // Backstage agent turns can be cancelled for real; ACP turns cannot.
  const abortRef = useRef<AbortController | null>(null);

  const acpAgents = useAppSettingsStore((s) => s.acpAgents);
  const acpTextGenAgentId = useAppSettingsStore((s) => s.acpTextGenAgentId);
  const setAcpTextGenAgentId = useAppSettingsStore(
    (s) => s.setAcpTextGenAgentId
  );

  const selectedAgent = acpTextGenAgentId
    ? (acpAgents.find((a) => a.id === acpTextGenAgentId) ?? null)
    : null;

  const chatKind = useAiSettingsStore((s) => s.settings.chat.kind);
  const agentModel = useAiSettingsStore((s) => s.settings.agentModel);
  const setChatRoute = useAiSettingsStore((s) => s.setChatRoute);
  const loadAiSettings = useAiSettingsStore((s) => s.load);
  const useBackstageAgent = chatKind === "backstage";
  const backstageAgentLabel = agentModel
    ? `Backstage agent (${getProvider(agentModel.providerId)?.name ?? agentModel.providerId})`
    : "Backstage agent";

  useEffect(() => {
    loadAiSettings().catch(() => undefined);
  }, [loadAiSettings]);

  const handleSend = async (userMessage: string) => {
    const trimmed = userMessage.trim();
    if (!trimmed || isLoading) {
      return;
    }

    const turnId = turnIdRef.current + 1;
    turnIdRef.current = turnId;

    // Snapshot the transcript before this turn so the prompt carries multi-turn
    // context (ACP sessions are stateless per call).
    const history = messages
      .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`)
      .join("\n");

    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", content: trimmed },
    ]);
    setIsLoading(true);

    const appendAssistant = (content: string) => {
      if (turnIdRef.current !== turnId) {
        return;
      }
      setMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), role: "assistant", content },
      ]);
    };

    try {
      if (useBackstageAgent) {
        const controller = new AbortController();
        abortRef.current = controller;
        const reply = await sendToBackstageAgent(
          [
            ...messages.map((m) => ({ role: m.role, content: m.content })),
            { role: "user", content: trimmed },
          ],
          controller.signal
        );
        appendAssistant(
          reply.text.trim() ||
            "The Backstage agent finished without a message. Try again or pick another model in Settings."
        );
        return;
      }

      if (!selectedAgent) {
        appendAssistant(
          "No AI agent is selected. Choose one above, or set one up in Settings > AI."
        );
        return;
      }

      const prompt = `${SYSTEM_PREAMBLE}\n\n${
        history ? `Conversation so far:\n${history}\n\n` : ""
      }User: ${trimmed}`;

      const response = await acpPrompt(selectedAgent, prompt);
      appendAssistant(
        response.trim() ||
          "The assistant finished without returning a message. Please try again or check the selected agent in Settings."
      );
    } catch (err) {
      appendAssistant(
        err instanceof Error
          ? `Error: ${err.message}`
          : "An unexpected error occurred. Please try again."
      );
    } finally {
      abortRef.current = null;
      if (turnIdRef.current === turnId) {
        setIsLoading(false);
      }
    }
  };

  const handleStop = () => {
    // ACP turns can't truly be cancelled. Invalidate the in-flight turn so its
    // eventual response is dropped, and close the turn with a marker so the feed
    // stops showing the processing indicator (which keys off a trailing user
    // turn with no reply).
    turnIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setIsLoading(false);
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "assistant", content: "Stopped." },
    ]);
  };

  return (
    <div className="bs-island bs-island-panel flex h-full flex-col overflow-hidden in-drawer:rounded-none in-drawer:bg-transparent in-drawer:shadow-none in-drawer:backdrop-blur-none">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-4 in-drawer:py-1 py-3">
        <div className="flex items-center gap-2">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10">
            <Bot className="size-4 text-primary" />
          </div>
          <div>
            <p className="font-medium text-sm">Assistant</p>
            <p className="text-muted-foreground text-xs">
              Chat to control the app and get help.
            </p>
          </div>
        </div>
        <button
          aria-label="Close assistant"
          className="in-drawer:flex in-drawer:size-12 shrink-0 in-drawer:items-center in-drawer:justify-center rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          onClick={onClose}
          type="button"
        >
          <X className="size-4" />
        </button>
      </div>

      {/* Agent / model selector */}
      <div className="flex items-center gap-2 px-4 in-drawer:py-1 py-2">
        <span className="shrink-0 text-muted-foreground text-xs">Agent</span>
        <Select
          onValueChange={(v) => {
            if (v === BACKSTAGE_AGENT_VALUE) {
              setChatRoute({ kind: "backstage" });
              return;
            }
            setChatRoute({ kind: "acp" });
            setAcpTextGenAgentId(!v || v === "none" ? null : v);
          }}
          value={
            useBackstageAgent
              ? BACKSTAGE_AGENT_VALUE
              : (acpTextGenAgentId ?? "none")
          }
        >
          <SelectTrigger className="in-drawer:min-h-12 w-full" size="sm">
            <SelectValue>
              {useBackstageAgent
                ? backstageAgentLabel
                : (selectedAgent?.name ?? "Select an agent")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={BACKSTAGE_AGENT_VALUE}>
              {backstageAgentLabel}
            </SelectItem>
            {acpAgents.length === 0 ? (
              <SelectItem disabled value="none">
                No ACP agents yet. Add one in Settings
              </SelectItem>
            ) : (
              acpAgents.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
      </div>

      {/* Message feed + composer (agent-elements) */}
      <AgentChat
        // Half a phone screen can be shorter than the empty chat: it scrolls.
        className={cn(
          "min-h-0 flex-1",
          messages.length === 0 &&
            "in-drawer:overflow-y-auto in-drawer:*:min-h-fit"
        )}
        emptyState={
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="flex in-drawer:hidden size-12 items-center justify-center rounded-2xl bg-primary/10">
              <Bot className="size-6 text-primary" />
            </div>
            <div className="space-y-1">
              <p className="font-medium text-sm">How can I help?</p>
              <p className="max-w-[260px] text-muted-foreground text-xs">
                Ask me to create projects, edit layers, or navigate the app. I
                can control Backstage for you.
              </p>
            </div>
          </div>
        }
        messages={toUIMessages(messages)}
        onSend={({ content }) => handleSend(content)}
        onStop={handleStop}
        status={chatStatusFor(isLoading)}
        suggestions={[
          {
            id: "new-project",
            label: "Create a new project",
            value: "Create a new project",
          },
          {
            id: "open-gallery",
            label: "Take me to the gallery",
            value: "Go to the gallery",
          },
        ]}
      />
    </div>
  );
}
