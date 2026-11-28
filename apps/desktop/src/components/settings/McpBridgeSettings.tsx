import { Badge } from "@repo/ui/badge";
import { Button } from "@repo/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@repo/ui/dialog";
import { Input } from "@repo/ui/input";
import { Check, Copy, Eye, EyeOff, KeyRound, RotateCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { sileo } from "sileo";
import { AgentPolicySettings } from "@/components/settings/AgentPolicySettings";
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
  type ConnectSnippet,
  isValidBridgePort,
  MAX_BRIDGE_PORT,
  MIN_BRIDGE_PORT,
  PROOF_LABELS,
  type SnippetId,
} from "@/lib/mcp-bridge-snippets";
import * as sounds from "@/lib/sounds";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

const MASKED_TOKEN = "•".repeat(32);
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

interface SnippetCardProps {
  copiedKey: string | null;
  onCopy: (snippetId: SnippetId, withToken: boolean) => void;
  snippet: ConnectSnippet;
}

function SnippetCard({ snippet, copiedKey, onCopy }: SnippetCardProps) {
  const plainKey = `${snippet.id}:plain`;
  const tokenKey = `${snippet.id}:token`;
  return (
    <article className="space-y-2 rounded-lg bg-muted/50 px-4 py-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium text-sm">{snippet.title}</h4>
        <Badge
          variant={snippet.proof === "code-read" ? "secondary" : "outline"}
        >
          {PROOF_LABELS[snippet.proof]}
        </Badge>
      </header>
      <pre className="overflow-x-auto rounded-md bg-background/60 px-3 py-2 font-mono text-xs">
        {snippet.code}
      </pre>
      <p className="text-muted-foreground text-xs leading-snug">
        {snippet.note}
      </p>
      <div className="flex items-center gap-2">
        <Button
          onClick={() => {
            sounds.click();
            onCopy(snippet.id, false);
          }}
          size="xs"
          variant="ghost"
        >
          {copiedKey === plainKey ? (
            <Check className="size-3.5" />
          ) : (
            <Copy className="size-3.5" />
          )}
          {copiedKey === plainKey ? "Copied" : "Copy"}
        </Button>
        <Button
          onClick={() => {
            sounds.click();
            onCopy(snippet.id, true);
          }}
          size="xs"
          variant="ghost"
        >
          {copiedKey === tokenKey ? (
            <Check className="size-3.5" />
          ) : (
            <KeyRound className="size-3.5" />
          )}
          {copiedKey === tokenKey ? "Copied" : "Copy with token"}
        </Button>
      </div>
    </article>
  );
}

interface McpBridgeSettingsProps {
  /** Path of the Backstage executable, when a stdio registration is offered. */
  exePath?: string | null;
}

export function McpBridgeSettings({ exePath = null }: McpBridgeSettingsProps) {
  const mcpPort = useAppSettingsStore((s) => s.mcpPort);
  const setMcpPort = useAppSettingsStore((s) => s.setMcpPort);

  const [status, setStatus] = useState<BridgeStatus | null>(null);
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
        }
      });
    const unlistenPromise = onBridgeStatus((next) => {
      if (!disposed) {
        setStatus(next);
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

  const activePort = status?.port ?? mcpPort;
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
      setStatus(await setBridgeEnabled(true));
    } catch (error) {
      sileo.error({
        title: "Could not restart the bridge",
        description: String(error),
      });
    }
  }, [portDraft, setMcpPort]);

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
      <div className="mb-3 flex items-center justify-between pr-2 pl-2">
        <h3 className="font-medium text-muted-foreground text-xs">
          Agent bridge (MCP)
        </h3>
        <Badge variant="destructive">Experimental</Badge>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3">
          <div className="flex-1 pr-4">
            <p className="flex items-center gap-2 font-medium text-sm">
              MCP bridge
              <StatusDot status={status} />
            </p>
            <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
              {describeBridgeStatus(status)}
            </p>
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
              disabled={!portChanged && status?.state === "running"}
              onClick={() => {
                sounds.click();
                handleApplyPort();
              }}
              size="sm"
              variant="outline"
            >
              {portChanged ? "Apply" : "Restart"}
            </Button>
          </div>
        </div>
        <p className="pl-4 text-muted-foreground text-xs leading-snug">
          The bridge listens on 127.0.0.1 only, while experimental features are
          on, and asks for the token below on every request. Turning
          experimental features off closes the port.
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3">
          <div className="min-w-0 flex-1 pr-4">
            <p className="font-medium text-sm">Access token</p>
            <p className="mt-0.5 truncate font-mono text-muted-foreground text-xs">
              {revealedToken ?? MASKED_TOKEN}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              aria-label={revealedToken ? "Hide token" : "Show token"}
              onClick={() => {
                sounds.click();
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
                sounds.click();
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
                sounds.click();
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

      <AgentPolicySettings />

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
          open ? sounds.dialogOpen() : sounds.dialogClose();
          setRotateOpen(open);
        }}
        open={rotateOpen}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Replace the access token?</DialogTitle>
          </DialogHeader>
          <p className="text-muted-foreground text-sm leading-snug">
            Every agent that uses the current token is refused from now on,
            until you give it the new token. The chat inside Backstage is not
            affected.
          </p>
          <DialogFooter>
            <Button
              onClick={() => {
                sounds.click();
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
                sounds.click();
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
