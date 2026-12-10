import { Button } from "@repo/ui/button";
import { openUrl } from "@tauri-apps/plugin-opener";
import { AlertTriangle, ExternalLink, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { SignInFailureNote } from "@/components/explore/my-channel-states";
import { click } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import {
  describeProblem,
  enableApiUrl,
  problemOf,
} from "@/lib/youtube-api-error";
import { useYtOAuthStore } from "@/stores/use-yt-oauth-store";

interface YoutubeProblemNoticeProps {
  /** What a YouTube call threw. */
  error: unknown;
  /** Runs the failed call again. */
  onRetry?: () => void;
  /** Opens Settings, for a sign-in that cannot start without a client. */
  onSettings?: () => void;
  /** A small box inside a panel or dialog instead of a page-sized notice. */
  compact?: boolean;
  /** A small pill above the title of the page-sized notice. */
  badge?: ReactNode;
  className?: string;
}

/**
 * Explains a failed YouTube call in plain words with the action that fixes
 * it: sign in again, turn the API on in Google Cloud, or try again. Never
 * shows Google's own message.
 */
export function YoutubeProblemNotice({
  error,
  onRetry,
  onSettings,
  compact = false,
  badge,
  className,
}: YoutubeProblemNoticeProps) {
  const problem = problemOf(error);
  const { title, detail } = describeProblem(problem);
  const apiUrl = enableApiUrl(error);
  const clientSaved = useYtOAuthStore((s) => s.clientSaved);
  const isConnecting = useYtOAuthStore((s) => s.isConnecting);
  const connect = useYtOAuthStore((s) => s.connect);
  const failure = useYtOAuthStore((s) => s.failure);
  const needsSignIn =
    problem === "signin" || problem === "scope" || problem === "noChannel";
  // A refused request may be the wrong account, or may pass on a retry.
  const offersSignIn = needsSignIn || problem === "forbidden";
  // A sign-in started from this notice that stopped says why right here.
  const signInFailure =
    offersSignIn && failure && !isConnecting ? failure : null;

  const actions = (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {offersSignIn &&
        (clientSaved ? (
          <Button
            disabled={isConnecting}
            onClick={() => {
              click();
              connect();
            }}
            size="sm"
          >
            {problem === "noChannel" || problem === "forbidden"
              ? "Sign in with another account"
              : "Sign in again"}
          </Button>
        ) : (
          onSettings && (
            <Button
              onClick={() => {
                click();
                onSettings();
              }}
              size="sm"
            >
              Open Settings
            </Button>
          )
        ))}
      {apiUrl && (
        <Button
          onClick={() => {
            click();
            openUrl(apiUrl);
          }}
          size="sm"
        >
          <ExternalLink className="size-4" />
          Open Google Cloud
        </Button>
      )}
      {onRetry && !needsSignIn && (
        <Button
          onClick={() => {
            click();
            onRetry();
          }}
          size="sm"
          variant={apiUrl || offersSignIn ? "ghost" : "default"}
        >
          <RefreshCw className="size-4" />
          Try again
        </Button>
      )}
    </div>
  );

  if (compact) {
    return (
      <div
        className={cn(
          "flex flex-col gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4",
          className
        )}
        role="alert"
      >
        <div className="flex gap-2.5">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="font-medium text-sm">{title}</p>
            <p className="text-muted-foreground text-xs leading-relaxed">
              {detail}
            </p>
          </div>
        </div>
        <div className="flex justify-start">{actions}</div>
        {signInFailure && <SignInFailureNote failure={signInFailure} />}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex h-full flex-col items-center justify-center p-8",
        className
      )}
      role="alert"
    >
      <div className="flex max-w-md flex-col items-center gap-4 rounded-xl border border-border bg-muted/30 p-8 text-center">
        <AlertTriangle className="size-10 text-muted-foreground opacity-60" />
        {badge}
        <div className="flex flex-col gap-1.5">
          <p className="font-medium text-base">{title}</p>
          <p className="text-muted-foreground text-sm leading-relaxed">
            {detail}
          </p>
        </div>
        {actions}
        {signInFailure && <SignInFailureNote failure={signInFailure} />}
      </div>
    </div>
  );
}
