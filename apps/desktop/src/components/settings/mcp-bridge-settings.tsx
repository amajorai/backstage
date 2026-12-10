import { Button } from "@repo/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@repo/ui/dialog";
import { Input } from "@repo/ui/input";
import { Switch } from "@repo/ui/switch";
import { Check, Copy, Eye, EyeOff, RotateCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { sileo } from "sileo";
import { Skeleton } from "@/components/shared/loading-skeleton";
import {
  type BridgeStatus,
  describeBridgeStatus,
  getBridgeStatus,
  onBridgeStatus,
  revealBridgeToken,
  rotateBridgeToken,
  setBridgeEnabled,
} from "@/lib/mcp-bridge";
import {
  buildConnectSnippets,
  isValidBridgePort,
  MAX_BRIDGE_PORT,
  MIN_BRIDGE_PORT,
  type SnippetId,
} from "@/lib/mcp-bridge-snippets";
import { RELEASE_FEATURES } from "@/lib/release-features";
import {
  click as playClick,
  dialogClose as playDialogClose,
  dialogOpen as playDialogOpen,
  switchOff as playSwitchOff,
  switchOn as playSwitchOn,
} from "@/lib/sounds";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { SnippetCard } from "./mcp-bridge-snippet-card";

const MASKED_TOKEN = "•".repeat(32);

const SWITCH_DESCRIPTION = RELEASE_FEATURES.assistant
  ? "Lets AI agents on this computer, such as Claude Code or Cursor, use Backstage. The agent in the chat panel also needs it for its Backstage tools."
  : "Lets AI agents on this computer, such as Claude Code or Cursor, use Backstage.";
const ROTATE_DESCRIPTION = RELEASE_FEATURES.assistant
  ? "Every agent that uses the current token is refused from now on, until you give it the new token. The chat inside Backstage is not affected."
  : "Every agent that uses the current token is refused from now on, until you give it the new token.";
const COPIED_FLASH_MS = 2000;

const STATUS_DOT_CLASS: Record<BridgeStatus["state"], string> = {
  running: "bg-green-500",
  starting: "bg-amber-500",
  stopped: "bg-muted-foreground",
  error: "bg-red-500",
};

const STATUS_LABEL: Record<BridgeStatus["state"], string> = {
  running: "Running",
  starting: "Starting",
  stopped: "Stopped",
  error: "Error",
};

interface StatusDotProps {
  status: BridgeStatus | null;
}

function StatusDot({ status }: StatusDotProps) {
  const label = status ? STATUS_LABEL[status.state] : "Checking";
  const dotClass = status
    ? STATUS_DOT_CLASS[status.state]
    : "bg-muted-foreground";
  return (
    <output
      aria-label={label}
      className={`inline-block size-2 rounded-full ${dotClass}`}
    />
  );
}

/** The line under "MCP bridge": what the listener is doing right now. */
function statusDescription(
  status: BridgeStatus | null,
  enabled: boolean,
  unreadable: boolean
): string {
  if (!status) {
    return unreadable
      ? "Could not read the bridge status. Reopen Settings to try again."
      : "Checking the bridge";
  }
  if (!enabled && status.state === "stopped") {
    return "Off. No port is open.";
  }
  return describeBridgeStatus(status);
}

interface McpBridgeSettingsProps {
  /** Path of the Backstage executable, when a stdio registration is offered. */
  exePath?: string | null;
}

export function McpBridgeSettings({ exePath = null }: McpBridgeSettingsProps) {
  const mcpPort = useAppSettingsStore((s) => s.mcpPort);
  const setMcpPort = useAppSettingsStore((s) => s.setMcpPort);
  const bridgeEnabled = useAppSettingsStore((s) => s.mcpBridgeEnabled);
  const setMcpBridgeEnabled = useAppSettingsStore((s) => s.setMcpBridgeEnabled);

  const [status, setStatus] = useState<BridgeStatus | null>(null);
  /** The status could not be read, as opposed to not read yet. */
  const [statusUnreadable, setStatusUnreadable] = useState(false);
  const [portDraft, setPortDraft] = useState(String(mcpPort));
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [rotateOpen, setRotateOpen] = useState(false);
  const [isRotating, setIsRotating] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    getBridgeStatus()
      .then((next) => {
        if (!disposed) {
          setStatus(next);
        }
      })
      .catch(() => {
        if (!disposed) {
          setStatus(null);
          setStatusUnreadable(true);
        }
      });
    const unlistenPromise = onBridgeStatus((next) => {
      if (!disposed) {
        setStatus(next);
        setStatusUnreadable(false);
      }
    });
    return () => {
      disposed = true;
      unlistenPromise.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    setPortDraft(String(mcpPort));
  }, [mcpPort]);

  // A stopped bridge still reports the port it last used. The saved port is
  // the one it opens on next, so the snippets and the Apply button follow it.
  const activePort =
    status && status.state !== "stopped" ? status.port : mcpPort;
  const snippets = useMemo(
    () => buildConnectSnippets({ port: activePort, token: null, exePath }),
    [activePort, exePath]
  );

  const flashCopied = useCallback((key: string) => {
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current));
    }, COPIED_FLASH_MS);
  }, []);

  const handleApplyPort = useCallback(async () => {
    const port = Number.parseInt(portDraft, 10);
    if (!isValidBridgePort(port)) {
      sileo.error({
        title: `Port must be between ${MIN_BRIDGE_PORT} and ${MAX_BRIDGE_PORT}`,
      });
      return;
    }
    try {
      await setMcpPort(port);
      // The port is saved either way. Only a bridge that is on is restarted
      // on it; an off bridge opens there the next time it is turned on.
      if (useAppSettingsStore.getState().mcpBridgeEnabled) {
        setStatus(await setBridgeEnabled(true));
      }
    } catch (error) {
      sileo.error({
        title: "Could not restart the bridge",
        description: String(error),
      });
    }
  }, [portDraft, setMcpPort]);

  const handleToggleBridge = useCallback(
    async (on: boolean) => {
      on ? playSwitchOn() : playSwitchOff();
      await setMcpBridgeEnabled(on);
      // The store keeps the old value when the switch could not be saved.
      if (useAppSettingsStore.getState().mcpBridgeEnabled !== on) {
        sileo.error({
          title: on
            ? "Could not turn the bridge on"
            : "Could not turn the bridge off",
          description: "The setting could not be saved. Try again.",
        });
      }
      try {
        const next = await getBridgeStatus();
        setStatus(next);
        setStatusUnreadable(false);
        if (!on && next.state !== "stopped") {
          sileo.error({
            title: "The bridge is still running",
            description:
              "It stays off after Backstage restarts. Restart Backstage to close the port now.",
          });
        }
      } catch {
        setStatus(null);
        setStatusUnreadable(true);
      }
    },
    [setMcpBridgeEnabled]
  );

  const handleToggleReveal = useCallback(async () => {
    if (revealedToken) {
      setRevealedToken(null);
      return;
    }
    try {
      setRevealedToken(await revealBridgeToken());
    } catch (error) {
      sileo.error({
        title: "Could not read the token",
        description: String(error),
      });
    }
  }, [revealedToken]);

  const handleCopyToken = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(await revealBridgeToken());
      flashCopied("token");
    } catch (error) {
      sileo.error({
        title: "Could not copy the token",
        description: String(error),
      });
    }
  }, [flashCopied]);

  const handleRotate = useCallback(async () => {
    setIsRotating(true);
    try {
      const fresh = await rotateBridgeToken();
      setRevealedToken((current) => (current ? fresh : null));
      setRotateOpen(false);
      sileo.success({
        title: "Token replaced",
        description: "Give the new token to every agent that used the old one.",
      });
    } catch (error) {
      sileo.error({
        title: "Could not replace the token",
        description: String(error),
      });
    } finally {
      setIsRotating(false);
    }
  }, []);

  const handleCopySnippet = useCallback(
    async (snippetId: SnippetId, withToken: boolean) => {
      try {
        const token = withToken ? await revealBridgeToken() : null;
        const built = buildConnectSnippets({
          port: activePort,
          token,
          exePath,
        });
        const snippet = built.find((candidate) => candidate.id === snippetId);
        if (!snippet) {
          return;
        }
        await navigator.clipboard.writeText(snippet.code);
        flashCopied(`${snippetId}:${withToken ? "token" : "plain"}`);
      } catch (error) {
        sileo.error({ title: "Could not copy", description: String(error) });
      }
    },
    [activePort, exePath, flashCopied]
  );

  const portChanged = portDraft !== String(activePort);

  return (
    <section className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between rounded-xl bg-[var(--bs-glass-solid)] px-4 py-3">
          <div className="flex-1 pr-4">
            <p className="font-medium text-sm">Allow agents to connect</p>
            <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
              {SWITCH_DESCRIPTION}
            </p>
          </div>
          <Switch
            aria-label="Allow agents to connect"
            checked={bridgeEnabled}
            onCheckedChange={(on) => {
              handleToggleBridge(on);
            }}
          />
        </div>
        <div className="flex items-center justify-between rounded-xl bg-[var(--bs-glass-solid)] px-4 py-3">
          <div className="flex-1 pr-4">
            <p className="flex items-center gap-2 font-medium text-sm">
              MCP bridge
              <StatusDot status={status} />
            </p>
            <Skeleton
              label="Checking the bridge"
              loading={status === null && !statusUnreadable}
            >
              <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
                {statusDescription(status, bridgeEnabled, statusUnreadable)}
              </p>
            </Skeleton>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <label
              className="text-muted-foreground text-xs"
              htmlFor="mcp-port-input"
            >
              Port
            </label>
            <Input
              className="w-24"
              id="mcp-port-input"
              max={MAX_BRIDGE_PORT}
              min={MIN_BRIDGE_PORT}
              onChange={(event) => setPortDraft(event.target.value)}
              type="number"
              value={portDraft}
            />
            <Button
              disabled={
                !(portChanged || (bridgeEnabled && status?.state !== "running"))
              }
              onClick={() => {
                playClick();
                handleApplyPort();
              }}
              size="sm"
              variant="outline"
            >
              {portChanged || !bridgeEnabled ? "Apply" : "Restart"}
            </Button>
          </div>
        </div>
        <p className="pl-4 text-muted-foreground text-xs leading-snug">
          The bridge listens on 127.0.0.1 only, and only while the switch above
          is on. It asks for the token below on every request. Turning it off
          closes the port.
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between rounded-xl bg-[var(--bs-glass-solid)] px-4 py-3">
          <div className="min-w-0 flex-1 pr-4">
            <p className="font-medium text-sm">Access token</p>
            <p className="mt-0.5 truncate text-muted-foreground text-xs">
              {revealedToken ?? MASKED_TOKEN}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              aria-label={revealedToken ? "Hide token" : "Show token"}
              onClick={() => {
                playClick();
                handleToggleReveal();
              }}
              size="icon-sm"
              variant="ghost"
            >
              {revealedToken ? (
                <EyeOff className="size-4" />
              ) : (
                <Eye className="size-4" />
              )}
            </Button>
            <Button
              aria-label="Copy token"
              onClick={() => {
                playClick();
                handleCopyToken();
              }}
              size="icon-sm"
              variant="ghost"
            >
              {copiedKey === "token" ? (
                <Check className="size-4" />
              ) : (
                <Copy className="size-4" />
              )}
            </Button>
            <Button
              onClick={() => {
                playClick();
                setRotateOpen(true);
              }}
              size="sm"
              variant="outline"
            >
              <RotateCw className="size-3.5" />
              Replace
            </Button>
          </div>
        </div>
        <p className="pl-4 text-muted-foreground text-xs leading-snug">
          Anyone who has this token and can run a program on this computer can
          drive Backstage. Treat it like a password.
        </p>
        {status && !status.tokenPersisted && status.state !== "stopped" && (
          <p className="pl-4 text-destructive text-xs leading-snug">
            The token could not be saved to secure storage. It will change when
            Backstage restarts.
          </p>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="pl-2 font-medium text-muted-foreground text-xs">
          Connect an agent
        </h3>
        {snippets.map((snippet) => (
          <SnippetCard
            copiedKey={copiedKey}
            key={snippet.id}
            onCopy={handleCopySnippet}
            snippet={snippet}
          />
        ))}
      </div>

      <Dialog
        onOpenChange={(open) => {
          open ? playDialogOpen() : playDialogClose();
          setRotateOpen(open);
        }}
        open={rotateOpen}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Replace the access token?</DialogTitle>
          </DialogHeader>
          <p className="text-muted-foreground text-sm leading-snug">
            {ROTATE_DESCRIPTION}
          </p>
          <DialogFooter>
            <Button
              onClick={() => {
                playClick();
                setRotateOpen(false);
              }}
              size="sm"
              variant="ghost"
            >
              Cancel
            </Button>
            <Button
              disabled={isRotating}
              onClick={() => {
                playClick();
                handleRotate();
              }}
              size="sm"
              variant="destructive"
            >
              Replace token
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
