import { Button } from "@repo/ui/button";
import { LogOut, RefreshCw } from "lucide-react";
import { useState } from "react";
import { sileo } from "sileo";
import { MyChannelTab } from "@/components/explore/MyChannelTab";
import { VideoAnalyticsPanel } from "@/components/explore/VideoAnalyticsPanel";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { PageLayout } from "@/components/shared/PageLayout";
import { PageNav } from "@/components/shared/PageNav";
import { click } from "@/lib/sounds";
import { signOutConfirmation } from "@/lib/youtube-sign-in";
import { useYtMyChannelStore } from "@/stores/use-yt-my-channel-store";
import { useYtOAuthStore } from "@/stores/use-yt-oauth-store";

interface MyChannelPageProps {
  onRemix: (thumbnailUrl: string, title: string) => void;
  onClose: () => void;
  onSettings: () => void;
}

export function MyChannelPage({
  onRemix,
  onClose,
  onSettings,
}: MyChannelPageProps) {
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  const isConnected = useYtOAuthStore((s) => s.isConnected);
  const isConnecting = useYtOAuthStore((s) => s.isConnecting);
  const isSigningOut = useYtOAuthStore((s) => s.isSigningOut);
  const channelName = useYtOAuthStore((s) => s.channelName);
  const disconnect = useYtOAuthStore((s) => s.disconnect);
  const isLoading = useYtMyChannelStore((s) => s.isLoading);
  const loadVideos = useYtMyChannelStore((s) => s.loadVideos);

  // A new sign-in (or a sign-out elsewhere) may switch the channel, so the
  // analytics drawer of the old one closes.
  if (selectedVideoId && (isConnecting || !isConnected)) {
    setSelectedVideoId(null);
  }

  const signOut = async () => {
    setConfirmSignOut(false);
    setSelectedVideoId(null);
    if (await disconnect()) {
      sileo.success({ title: "Signed out of YouTube" });
      return;
    }
    const failure = useYtOAuthStore.getState().failure;
    sileo.error({
      title: failure?.title ?? "Could not sign out",
      description: failure?.detail,
    });
  };

  const toolbar = (
    <>
      <PageNav onBack={onClose} />
      {isConnected && (
        <div className="ml-auto flex items-center gap-2">
          <Button
            disabled={isLoading}
            onClick={() => {
              click();
              loadVideos();
            }}
            size="sm"
            variant="ghost"
          >
            <RefreshCw className="size-3.5" />
            Refresh
          </Button>
          <div className="h-4 w-px bg-border" />
          <Button
            disabled={isSigningOut}
            onClick={() => {
              click();
              setConfirmSignOut(true);
            }}
            size="sm"
            variant="ghost"
          >
            <LogOut className="size-3.5" />
            {isSigningOut ? "Signing out" : "Sign out"}
          </Button>
        </div>
      )}
    </>
  );

  return (
    <>
      <PageLayout toolbar={toolbar}>
        <MyChannelTab
          onRemix={onRemix}
          onSelectVideo={setSelectedVideoId}
          onSettings={onSettings}
        />
      </PageLayout>
      <VideoAnalyticsPanel
        onClose={() => setSelectedVideoId(null)}
        onSettings={onSettings}
        videoId={selectedVideoId}
      />
      <ConfirmDialog
        confirmLabel="Sign out"
        {...signOutConfirmation(channelName)}
        onConfirm={signOut}
        onOpenChange={setConfirmSignOut}
        open={confirmSignOut}
        tone="destructive-soft"
      />
    </>
  );
}
