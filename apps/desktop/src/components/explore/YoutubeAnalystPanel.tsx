// biome-ignore-all lint/style/useFilenamingConvention: the explore components are PascalCase files; renaming this one pulls ExplorePage.tsx into the change
import {
  Credenza,
  CredenzaClose,
  CredenzaContent,
  CredenzaDescription,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Bot, X } from "lucide-react";
import { useEffect } from "react";
import { AgentChat } from "@/components/agent-elements/agent-chat";
import { useChatTurns } from "@/hooks/use-chat-turns";
import { acpPrompt } from "@/lib/acp-client";
import { cn } from "@/lib/utils";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useYtMyChannelStore } from "@/stores/use-yt-my-channel-store";
import { useYtOAuthStore } from "@/stores/use-yt-oauth-store";

interface YoutubeAnalystPanelProps {
  open: boolean;
  onClose: () => void;
}

const TOP_VIDEO_LIMIT = 20;

export function YoutubeAnalystPanel({
  open,
  onClose,
}: YoutubeAnalystPanelProps) {
  const acpAgents = useAppSettingsStore((s) => s.acpAgents);
  const acpTextGenAgentId = useAppSettingsStore((s) => s.acpTextGenAgentId);

  const channelName = useYtOAuthStore((s) => s.channelName);
  const channelId = useYtOAuthStore((s) => s.channelId);
  const isConnected = useYtOAuthStore((s) => s.isConnected);
  const channel = useYtMyChannelStore((s) => s.channel);
  const videos = useYtMyChannelStore((s) => s.videos);
  const loadVideos = useYtMyChannelStore((s) => s.loadVideos);

  // The answers draw on the channel's videos; load them if My Channel has not.
  useEffect(() => {
    if (open && isConnected) {
      const { channel: loaded, isLoading } = useYtMyChannelStore.getState();
      if (!(loaded || isLoading)) {
        loadVideos();
      }
    }
  }, [open, isConnected, loadVideos]);

  const chat = useChatTurns(async (question) => {
    const agent = acpTextGenAgentId
      ? acpAgents.find((a) => a.id === acpTextGenAgentId)
      : null;
    if (!agent) {
      return "No AI agent is set up yet. Choose one in Settings > AI, under Agents.";
    }

    const topVideos = videos
      .slice()
      .sort((a, b) => b.viewCount - a.viewCount)
      .slice(0, TOP_VIDEO_LIMIT)
      .map((v) => ({
        id: v.id,
        title: v.title,
        viewCount: v.viewCount,
        likeCount: v.likeCount,
        commentCount: v.commentCount,
        publishedAt: v.publishedAt,
        durationSeconds: v.durationSeconds,
      }));

    const context = {
      channelName,
      channelId,
      subscriberCount: channel?.subscriberCount ?? null,
      totalViews: channel?.viewCount ?? null,
      videoCount: channel?.videoCount ?? null,
      topVideos,
    };

    const prompt = `You are a YouTube analytics expert and creative strategist helping a content creator improve their channel.

Channel data:
${JSON.stringify(context, null, 2)}

User question: ${question}

Provide specific, actionable insights based on the data.`;

    return await acpPrompt(agent, prompt);
  });

  return (
    <Credenza
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
      open={open}
      variant="sheet"
    >
      <CredenzaContent className="overflow-x-hidden">
        <CredenzaHeader className="flex flex-row items-center justify-between border-border border-b in-drawer:py-2 pb-4 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10">
              <Bot className="size-4 text-primary" />
            </div>
            <div>
              <CredenzaTitle>YouTube AI Analyst</CredenzaTitle>
              <CredenzaDescription className="in-drawer:sr-only mt-0.5">
                Ask questions about your channel performance and get AI-powered
                insights.
              </CredenzaDescription>
            </div>
          </div>
          <CredenzaClose asChild>
            <button
              aria-label="Close panel"
              className="in-drawer:flex in-drawer:size-12 shrink-0 in-drawer:items-center in-drawer:justify-center rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              type="button"
            >
              <X className="size-4" />
            </button>
          </CredenzaClose>
        </CredenzaHeader>

        {/* Message feed + composer (agent-elements) */}
        <AgentChat
          // Half a phone screen can be shorter than the empty chat: it scrolls.
          className={cn(
            "min-h-0 flex-1",
            chat.messages.length === 0 &&
              "in-drawer:overflow-y-auto in-drawer:*:min-h-fit"
          )}
          emptyStatePosition="center"
          {...chat}
          suggestions={[
            {
              id: "top-videos",
              label: "What are my top videos?",
              value: "What are my top-performing videos and why?",
            },
            {
              id: "growth-ideas",
              label: "Ideas to grow",
              value: "Give me content ideas to grow my channel.",
            },
          ]}
        />
      </CredenzaContent>
    </Credenza>
  );
}
