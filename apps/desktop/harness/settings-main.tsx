// TEMPORARY harness page for Settings > AI and the chat agent switcher.
// Params: theme=light|dark, view=settings|chat, keys=..., bad=..., ollama=up,
// route=1 (seed a routed setup), agents=1 (seed ACP agents), empty=1.
import { TooltipProvider } from "@repo/ui/tooltip";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installTauriMocks } from "./tauri-mocks";
import "../src/index.css";

installTauriMocks();

const params = new URLSearchParams(window.location.search);
document.documentElement.classList.toggle(
  "dark",
  params.get("theme") !== "light"
);

const seeded = {
  schemaVersion: 1,
  routing: {
    text: {
      kind: "provider",
      providerId: "anthropic",
      modelId: "claude-sonnet-4-5",
    },
    images: { kind: "provider", providerId: "google", modelId: "gemini-3.1-flash-image-preview" },
    embeddings: { kind: "auto" },
  },
  chat: { kind: params.get("chat") === "acp" ? "acp" : "backstage" },
  agentModel: {
    providerId: "openrouter",
    modelId: "anthropic/claude-sonnet-4.5",
  },
  endpoints: {},
};

const internals = (
  window as unknown as {
    __TAURI_INTERNALS__: {
      invoke: (cmd: string, args: unknown, options?: unknown) => Promise<unknown>;
    };
  }
).__TAURI_INTERNALS__;
const baseInvoke = internals.invoke;
internals.invoke = (cmd, args, options) => {
  const record = (args ?? {}) as Record<string, unknown>;
  if (cmd === "plugin:store|get" && params.get("route") === "1") {
    if (record.key === "ai_settings") {
      return Promise.resolve([seeded, true]);
    }
  }
  return baseInvoke(cmd, args, options);
};

const start = async (): Promise<void> => {
  const { useAppSettingsStore } = await import(
    "../src/stores/use-app-settings-store"
  );
  if (params.get("agents") === "1") {
    useAppSettingsStore.setState({
      experimentalFeaturesEnabled: true,
      acpAgents: [
        {
          id: "claude-code",
          name: "Claude Code",
          command: "npx",
          args: ["-y", "@zed-industries/claude-code-acp"],
          envVars: [],
        },
        {
          id: "codex",
          name: "OpenAI Codex",
          command: "npx",
          args: ["-y", "@zed-industries/codex-acp"],
          envVars: [],
        },
        {
          id: "gemini",
          name: "Gemini CLI",
          command: "gemini",
          args: ["--experimental-acp"],
          envVars: [],
        },
      ],
    } as never);
  }
  const rootElement = document.getElementById("root");
  if (!rootElement) {
    throw new Error("Root element not found");
  }
  const { Toaster } = await import("../src/components/ui/sonner");
  if (params.get("view") === "chat") {
    const { ChatPanel } = await import("../src/components/GlobalChat");
    createRoot(rootElement).render(
      <StrictMode>
        <TooltipProvider>
          <div className="flex h-screen w-screen bg-muted text-foreground">
            <div className="flex-1" />
            <div className="h-full w-[29rem] p-1">
              <ChatPanel onClose={() => undefined} />
            </div>
          </div>
        </TooltipProvider>
      </StrictMode>
    );
    return;
  }
  const { SettingsPage } = await import("../src/components/SettingsPage");
  createRoot(rootElement).render(
    <StrictMode>
      <TooltipProvider>
        <div className="flex h-screen w-screen flex-col bg-muted pt-1 text-foreground">
          <SettingsPage onClose={() => undefined} />
        </div>
        <Toaster />
      </TooltipProvider>
    </StrictMode>
  );
};

start();
