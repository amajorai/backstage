import { useState } from "react";
import { MyChannelTab } from "@/components/explore/MyChannelTab";
import { VideoAnalyticsPanel } from "@/components/explore/VideoAnalyticsPanel";
import { PageLayout } from "@/components/shared/PageLayout";
import { PageNav } from "@/components/shared/PageNav";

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

  return (
    <>
      <PageLayout
        toolbar={<PageNav onBack={onClose} />}
        toolbarClassName="rounded-xl"
      >
        <MyChannelTab
          onRemix={onRemix}
          onSelectVideo={setSelectedVideoId}
          onSettings={onSettings}
        />
      </PageLayout>
      <VideoAnalyticsPanel
        onClose={() => setSelectedVideoId(null)}
        videoId={selectedVideoId}
      />
    </>
  );
}
