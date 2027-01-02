import { Badge } from "@repo/ui/badge";
import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { useCallback, useEffect, useState } from "react";
import {
  describeCaller,
  dropPermission,
  enqueuePermission,
  getPendingPermissions,
  onPermissionRequest,
  onPermissionResolved,
  type PermissionDecision,
  type PermissionRequest,
  respondToPermission,
} from "@/lib/agent-permissions";
import {
  click as playClick,
  dialogClose as playDialogClose,
} from "@/lib/sounds";

const RISK_LABELS: Record<PermissionRequest["risk"], string> = {
  read: "Looks only",
  write: "Changes your project",
  destructive: "Deletes or overwrites",
};

const titleOf = ({ capture, share }: PermissionRequest): string => {
  if (capture) {
    return "Allow a recording?";
  }
  return share ? "Show the agent a picture?" : "Allow this action?";
};

const badgeOf = ({ capture, risk, share }: PermissionRequest): string => {
  if (capture) {
    return "Starts a capture";
  }
  return share ? "Shares a picture" : RISK_LABELS[risk];
};

/** Brings the window to the user's attention; a missing permission is fine. */
const requestAttention = async (): Promise<void> => {
  try {
    const { getCurrentWindow, UserAttentionType } = await import(
      "@tauri-apps/api/window"
    );
    await getCurrentWindow().requestUserAttention(
      UserAttentionType.Informational
    );
  } catch {
    // The prompt is still shown in the window.
  }
};

/**
 * Asks the user before an agent runs a tool that the policy marks "ask"
 * (Settings, AI, agent permissions). Mount it once, in the main window.
 * Closing the dialog is a refusal.
 */
export function AgentPermissionPrompt() {
  const [queue, setQueue] = useState<PermissionRequest[]>([]);

  useEffect(() => {
    let disposed = false;
    getPendingPermissions()
      .then((pending) => {
        if (!disposed) {
          setQueue((current) =>
            (pending ?? []).reduce(enqueuePermission, current)
          );
        }
      })
      .catch(() => undefined);
    const unlistenRequest = onPermissionRequest((request) => {
      if (!disposed) {
        setQueue((current) => enqueuePermission(current, request));
        requestAttention();
      }
    });
    const unlistenResolved = onPermissionResolved((requestId) => {
      if (!disposed) {
        setQueue((current) => dropPermission(current, requestId));
      }
    });
    return () => {
      disposed = true;
      unlistenRequest.then((unlisten) => unlisten()).catch(() => undefined);
      unlistenResolved.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, []);

  const current = queue[0] ?? null;

  const answer = useCallback(
    (request: PermissionRequest, decision: PermissionDecision) => {
      setQueue((queued) => dropPermission(queued, request.requestId));
      // A prompt that already ran out of time answers with an error.
      respondToPermission(request.requestId, decision).catch(() => undefined);
    },
    []
  );

  if (!current) {
    return null;
  }

  return (
    <Credenza
      onOpenChange={(open) => {
        if (!open) {
          playDialogClose();
          answer(current, "deny");
        }
      }}
      open
    >
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle>{titleOf(current)}</CredenzaTitle>
        </CredenzaHeader>
        <div className="space-y-3">
          <p className="text-sm leading-snug">
            {describeCaller(current.caller)} wants to run{" "}
            <span className="font-medium">{current.title}</span>.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={
                current.capture || current.risk === "destructive"
                  ? "destructive"
                  : "secondary"
              }
            >
              {badgeOf(current)}
            </Badge>
            <span className="font-mono text-muted-foreground text-xs">
              {current.tool}
            </span>
          </div>
          {current.capture && (
            <p className="text-muted-foreground text-xs leading-snug">
              This records your screen, a window, your camera or your
              microphone. The recording stays on this computer, but the agent
              can look at it afterwards.
            </p>
          )}
          {current.share && (
            <p className="text-muted-foreground text-xs leading-snug">
              The agent gets a small still of one of your reference videos and
              sends it to the AI provider it works with, for example Anthropic
              for Claude Code. The video itself stays on this computer.
            </p>
          )}
          <pre className="max-h-48 overflow-auto rounded-md bg-muted/50 px-3 py-2 font-mono text-xs">
            {current.summary}
          </pre>
          {queue.length > 1 && (
            <p className="text-muted-foreground text-xs">
              {queue.length - 1} more request
              {queue.length > 2 ? "s are" : " is"} waiting.
            </p>
          )}
        </div>
        <CredenzaFooter>
          <Button
            onClick={() => {
              playClick();
              answer(current, "deny");
            }}
            size="sm"
            variant="ghost"
          >
            Refuse
          </Button>
          {current.allowAlways && (
            <Button
              onClick={() => {
                playClick();
                answer(current, "allow_always");
              }}
              size="sm"
              variant="outline"
            >
              Allow until Backstage closes
            </Button>
          )}
          <Button
            onClick={() => {
              playClick();
              answer(current, "allow_once");
            }}
            size="sm"
          >
            Allow once
          </Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}
