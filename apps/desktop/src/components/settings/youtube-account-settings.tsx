import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { SignInFailureNote } from "@/components/explore/my-channel-states";
import { SettingRow } from "@/components/settings/setting-row";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { click, delete_, success } from "@/lib/sounds";
import { GOOGLE_CLOUD_LINKS, signOutConfirmation } from "@/lib/youtube-sign-in";
import { useYtOAuthStore } from "@/stores/use-yt-oauth-store";

/** Shows the start and end of a client id, never the whole of it. */
function shortClientId(clientId: string): string {
  const name = clientId.split(".")[0] ?? clientId;
  return name.length > 18 ? `${name.slice(0, 8)}...${name.slice(-6)}` : name;
}

function CloudLink({ href, label }: { href: string; label: string }) {
  return (
    <button
      className="inline-flex items-center gap-1 text-left text-muted-foreground text-xs hover:text-foreground hover:underline"
      onClick={() => {
        click();
        openUrl(href).catch(() => undefined);
      }}
      type="button"
    >
      <ExternalLink className="size-3 shrink-0" />
      {label}
    </button>
  );
}

interface ClientFormProps {
  /** Shows Cancel, for changing a client that is already saved. */
  onCancel?: () => void;
  onSaved: () => void;
}

/** Inputs for the OAuth client id and secret. */
function ClientForm({ onCancel, onSaved }: ClientFormProps) {
  const saveClient = useYtOAuthStore((s) => s.saveClient);
  const [idInput, setIdInput] = useState("");
  const [secretInput, setSecretInput] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const canSave = idInput.trim() !== "" && secretInput.trim() !== "";

  const handleSave = async () => {
    if (!canSave || isSaving) {
      return;
    }
    click();
    setIsSaving(true);
    const saved = await saveClient(idInput, secretInput);
    setIsSaving(false);
    if (saved) {
      success();
      setIdInput("");
      setSecretInput("");
      onSaved();
    }
  };

  return (
    <SettingRow
      description="The Desktop app client from your Google Cloud project. The secret is kept in your system's secure store."
      icon={<BrandLogo name="google" />}
      title="Google OAuth client"
    >
      <Input
        aria-label="OAuth client ID"
        autoComplete="off"
        className="w-48"
        onChange={(e) => setIdInput(e.target.value)}
        placeholder="Client ID"
        spellCheck={false}
        value={idInput}
      />
      <Input
        aria-label="OAuth client secret"
        autoComplete="off"
        className="w-48"
        onChange={(e) => setSecretInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            handleSave();
          }
        }}
        placeholder="Client secret"
        type="password"
        value={secretInput}
      />
      {onCancel && (
        <Button
          onClick={() => {
            click();
            onCancel();
          }}
          size="sm"
          variant="ghost"
        >
          Cancel
        </Button>
      )}
      <Button disabled={!canSave || isSaving} onClick={handleSave} size="sm">
        {isSaving ? "Saving" : "Save"}
      </Button>
    </SettingRow>
  );
}

/** The saved client: its id, and Change and Remove while signed out. */
function SavedClientRow({ onChange }: { onChange: () => void }) {
  const clientId = useYtOAuthStore((s) => s.clientId);
  const busy = useYtOAuthStore((s) => s.isConnected || s.isConnecting);
  const forgetClient = useYtOAuthStore((s) => s.forgetClient);

  return (
    <SettingRow
      description={
        busy
          ? "Sign out first to change or remove the client."
          : "Saved. The secret stays in your system's secure store."
      }
      icon={<BrandLogo name="google" />}
      title="Google OAuth client"
    >
      <span className="max-w-48 truncate font-mono text-muted-foreground text-xs">
        {clientId ? shortClientId(clientId) : "Saved"}
      </span>
      {!busy && (
        <>
          <Button
            onClick={() => {
              click();
              onChange();
            }}
            size="sm"
            variant="ghost"
          >
            Change
          </Button>
          <Button
            onClick={() => {
              delete_();
              forgetClient();
            }}
            size="sm"
            variant="ghost"
          >
            Remove
          </Button>
        </>
      )}
    </SettingRow>
  );
}

function channelRowDescription(connected: boolean, clientSaved: boolean) {
  if (connected) {
    return "Signed in. My Channel shows your videos and their analytics.";
  }
  if (clientSaved) {
    return "Opens Google in your browser to let Backstage see your channel and set thumbnails.";
  }
  return "Save your OAuth client above first.";
}

/** Sign in, the sign-in under way, or the signed-in channel with Sign out. */
function ChannelControl({
  canSignIn,
  onSignOut,
}: {
  canSignIn: boolean;
  onSignOut: () => void;
}) {
  const isConnected = useYtOAuthStore((s) => s.isConnected);
  const isConnecting = useYtOAuthStore((s) => s.isConnecting);
  const isSigningOut = useYtOAuthStore((s) => s.isSigningOut);
  const channelName = useYtOAuthStore((s) => s.channelName);
  const channelThumbnail = useYtOAuthStore((s) => s.channelThumbnail);
  const { connect, cancel } = useYtOAuthStore.getState();

  if (isConnecting) {
    return (
      <>
        <span className="text-muted-foreground text-sm">
          Finish signing in in your browser
        </span>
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
      </>
    );
  }
  if (isConnected) {
    return (
      <>
        {channelThumbnail && (
          // biome-ignore lint/performance/noImgElement: a remote YouTube avatar, in a Vite app with no image optimiser.
          <img
            alt=""
            className="size-7 rounded-full"
            height={28}
            referrerPolicy="no-referrer"
            src={channelThumbnail}
            width={28}
          />
        )}
        {channelName && (
          <span className="max-w-48 truncate text-sm">{channelName}</span>
        )}
        <Button
          disabled={isSigningOut}
          onClick={() => {
            click();
            onSignOut();
          }}
          size="sm"
          variant="destructive"
        >
          {isSigningOut ? "Signing out" : "Sign out"}
        </Button>
      </>
    );
  }
  return (
    <Button
      disabled={!canSignIn}
      onClick={() => {
        click();
        connect();
      }}
      size="sm"
    >
      Sign in with Google
    </Button>
  );
}

/**
 * Settings > YouTube Account: the user's own Google OAuth client, and the
 * sign-in that uses it. The client secret is sent to the secure store once
 * and never read back; only the client id is shown.
 */
export function YoutubeAccountSettings() {
  const isLoaded = useYtOAuthStore((s) => s.isLoaded);
  const isConnected = useYtOAuthStore((s) => s.isConnected);
  const channelName = useYtOAuthStore((s) => s.channelName);
  const clientSaved = useYtOAuthStore((s) => s.clientSaved);
  const failure = useYtOAuthStore((s) => s.failure);
  const disconnect = useYtOAuthStore((s) => s.disconnect);

  const [editing, setEditing] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const showForm = isLoaded && (!clientSaved || editing);

  return (
    <div className="space-y-4">
      <p className="mb-3 pl-2 font-medium text-muted-foreground text-xs">
        YouTube Account
      </p>
      <div className="space-y-2">
        {showForm ? (
          <ClientForm
            onCancel={editing ? () => setEditing(false) : undefined}
            onSaved={() => setEditing(false)}
          />
        ) : (
          <SavedClientRow onChange={() => setEditing(true)} />
        )}
        <SettingRow
          description={channelRowDescription(isConnected, clientSaved)}
          icon={<BrandLogo name="youtube" />}
          title="YouTube channel"
        >
          <ChannelControl
            canSignIn={clientSaved && !editing}
            onSignOut={() => setConfirmSignOut(true)}
          />
        </SettingRow>
        {failure && <SignInFailureNote failure={failure} />}
        <div className="flex flex-col gap-1.5 pl-4">
          <CloudLink
            href={GOOGLE_CLOUD_LINKS.credentials}
            label="Create a Desktop app OAuth client in Google Cloud"
          />
          <CloudLink
            href={GOOGLE_CLOUD_LINKS.testUsers}
            label="Add your Google account as a test user"
          />
          <CloudLink
            href={GOOGLE_CLOUD_LINKS.dataApi}
            label="Turn on the YouTube Data API v3"
          />
          <CloudLink
            href={GOOGLE_CLOUD_LINKS.analyticsApi}
            label="Turn on the YouTube Analytics API"
          />
        </div>
      </div>
      <ConfirmDialog
        confirmLabel="Sign out"
        {...signOutConfirmation(channelName)}
        onConfirm={() => {
          setConfirmSignOut(false);
          disconnect();
        }}
        onOpenChange={setConfirmSignOut}
        open={confirmSignOut}
        tone="destructive-soft"
      />
    </div>
  );
}
