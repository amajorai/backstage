import { Button } from "@repo/ui/button";
import { AlertTriangle, ExternalLink, Globe, Tv2 } from "lucide-react";
import type { ReactNode } from "react";
import { ExperimentalPill } from "@/components/shared/experimental-pill";
import { click } from "@/lib/sounds";
import type { SignInFailure } from "@/lib/youtube-sign-in";
import { useYtOAuthStore } from "@/stores/use-yt-oauth-store";

// The My Channel page before a channel is loaded: signed out, waiting for
// Google's consent page, and why the last sign-in stopped.

function StateCard({
  icon,
  title,
  detail,
  children,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center p-8">
      <div className="flex max-w-md flex-col items-center gap-4 rounded-xl border border-border bg-muted/30 p-8 text-center">
        <div className="text-muted-foreground opacity-50">{icon}</div>
        <ExperimentalPill page="my-channel" />
        <div className="flex flex-col gap-1.5">
          <p className="font-medium text-base">{title}</p>
          <p className="text-muted-foreground text-sm leading-relaxed">
            {detail}
          </p>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Why the last sign-in command stopped, under the state card's buttons. */
export function SignInFailureNote({ failure }: { failure: SignInFailure }) {
  return (
    <div
      className="flex w-full gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-left"
      role="alert"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-medium text-sm">{failure.title}</p>
        <p className="text-muted-foreground text-xs leading-relaxed">
          {failure.detail}
        </p>
      </div>
    </div>
  );
}

export function ChannelSignedOut({ onSettings }: { onSettings: () => void }) {
  const clientSaved = useYtOAuthStore((s) => s.clientSaved);
  const failure = useYtOAuthStore((s) => s.failure);
  const connect = useYtOAuthStore((s) => s.connect);

  return (
    <StateCard
      detail={
        clientSaved
          ? "Sign in with the Google account that owns your channel to see your videos, their analytics and set thumbnails."
          : "Add your Google Cloud OAuth client in Settings, YouTube Account, then sign in with the Google account that owns your channel."
      }
      icon={<Tv2 className="size-12" />}
      title="Connect your YouTube channel"
    >
      {clientSaved ? (
        <Button
          onClick={() => {
            click();
            connect();
          }}
          size="sm"
        >
          Sign in with Google
        </Button>
      ) : (
        <Button
          onClick={() => {
            click();
            onSettings();
          }}
          size="sm"
        >
          Open Settings
        </Button>
      )}
      {failure && <SignInFailureNote failure={failure} />}
    </StateCard>
  );
}

export function ChannelSigningIn() {
  const authUrl = useYtOAuthStore((s) => s.authUrl);
  const reopen = useYtOAuthStore((s) => s.reopenConsentPage);
  const cancel = useYtOAuthStore((s) => s.cancel);

  return (
    <StateCard
      detail="Google's sign-in page is open in your browser. Choose the account that owns your channel and allow access. This page updates by itself when you are done."
      icon={<Globe className="size-12" />}
      title="Finish signing in in your browser"
    >
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button
          disabled={!authUrl}
          onClick={() => {
            click();
            reopen();
          }}
          size="sm"
          variant="outline"
        >
          <ExternalLink className="size-4" />
          Open the page again
        </Button>
        <Button
          onClick={() => {
            click();
            cancel();
          }}
          size="sm"
          variant="ghost"
        >
          Cancel
        </Button>
      </div>
    </StateCard>
  );
}
