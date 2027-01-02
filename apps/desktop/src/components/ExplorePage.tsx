import { Button } from "@repo/ui/button";
import { useTabSlide } from "@repo/ui/hooks/use-tab-slide";
import { Bot, Search, Settings } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ExploreFeed } from "@/components/explore/explore-feed";
import { SavedVideos } from "@/components/explore/saved-videos";
import {
  CATEGORIES,
  type CategoryId,
  SAVED_CATEGORY_ID,
  TRENDING_ID,
} from "@/components/explore/use-explore-feed";
import { YoutubeAnalystPanel } from "@/components/explore/YoutubeAnalystPanel";
import { EmptyState } from "@/components/gallery/EmptyState";
import { ScrollFadeEffect } from "@/components/scroll-fade-effect";
import { ChipMark, FilterChip } from "@/components/shared/FilterChip";
import { HistorySearchField } from "@/components/shared/HistorySearchField";
import { PageLayout } from "@/components/shared/PageLayout";
import { PageNav } from "@/components/shared/PageNav";
import { usePersistedViewMode } from "@/hooks/use-persisted-view-mode";
import { RELEASE_FEATURES } from "@/lib/release-features";
import * as sounds from "@/lib/sounds";
import type { YoutubeVideo } from "@/lib/youtube-api";
import { getYoutubeApiKey } from "@/lib/youtube-store";
import { ALL_SAVED_ID } from "@/stores/use-yt-collections-store";

const CATEGORY_IDS = CATEGORIES.map((category) => category.id);

interface ExplorePageProps {
  onRemix: (thumbnailUrl: string, title: string) => void;
  onClose: () => void;
  onSettings: () => void;
}

export function ExplorePage({
  onRemix,
  onClose,
  onSettings,
}: ExplorePageProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryId>(TRENDING_ID);
  /** The submitted search; another one, or the same again, is a new round. */
  const [search, setSearch] = useState({ query: "", round: 0 });
  const [count, setCount] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const [viewMode, setViewMode] = usePersistedViewMode(
    "view-mode:explore",
    "3"
  );
  const [analystOpen, setAnalystOpen] = useState(false);
  const [collectionId, setCollectionId] = useState<string>(ALL_SAVED_ID);

  useEffect(() => {
    getYoutubeApiKey().then(setApiKey);
  }, []);

  /** Starts the open feed over, with a search or without one. */
  const restart = (query: string) =>
    setSearch((last) => ({ query, round: last.round + 1 }));
  const slide = useTabSlide({
    // A search has no chip of its own to move the mark from.
    drag: !search.query,
    onTab: setCategory,
    tab: category,
    tabs: CATEGORY_IDS,
  });
  const openCategory = (id: CategoryId) => {
    setSearchInput("");
    if (id !== category && !search.query) {
      slide.to(id);
      return;
    }
    setCategory(id);
    restart("");
  };

  const remix = (video: YoutubeVideo) =>
    onRemix(video.thumbnailUrl, video.title);

  const toolbar = (
    <>
      <PageNav
        onBack={onClose}
        viewMode={{ value: viewMode, onChange: setViewMode }}
      />
      <div className="absolute left-1/2 -translate-x-1/2">
        <HistorySearchField
          count={count}
          history="explore"
          onChange={setSearchInput}
          onClear={() => {
            setSearchInput("");
            restart("");
          }}
          onSubmit={(q) => {
            setSearchInput(q);
            restart(q);
          }}
          placeholder="Search YouTube"
          value={searchInput}
        />
      </div>
      {/* The analyst answers through an assistant agent, so it ships only
          with the assistant. */}
      {RELEASE_FEATURES.assistant && (
        <Button
          aria-label="AI Analyst"
          onClick={() => {
            sounds.click();
            setAnalystOpen(true);
          }}
          size="icon-sm"
          title="AI Analyst"
          variant="ghost"
        >
          <Bot className="size-4" />
        </Button>
      )}
    </>
  );

  if (!apiKey) {
    return (
      <PageLayout toolbar={toolbar}>
        <EmptyState
          action={{
            icon: <Settings className="size-4" />,
            label: "Open Settings",
            onClick: onSettings,
          }}
          description="Add your YouTube Data API v3 key in Settings to explore trending thumbnails."
          icon={<Search className="size-10" />}
          title="YouTube API key required"
        />
      </PageLayout>
    );
  }

  return (
    <>
      <PageLayout toolbar={toolbar}>
        <div className="relative flex flex-1 flex-col overflow-hidden">
          {/* The filters are the top of the scroll area, so the whole page
              slides under the floating header. */}
          <ScrollFadeEffect
            className="bs-under-header flex-1 p-4"
            ref={scrollRef}
          >
            <div className="group/chips scrollbar-none relative -mx-4 -mt-4 flex shrink-0 items-center gap-1.5 overflow-x-auto px-5 py-3">
              <ChipMark mark={slide.mark} />
              {CATEGORIES.map((cat) => (
                <FilterChip
                  active={category === cat.id && !search.query}
                  key={cat.id}
                  onClick={() => openCategory(cat.id)}
                  tab={cat.id}
                >
                  {cat.label}
                </FilterChip>
              ))}
            </div>
            <div
              className="max-md:-mx-4 max-md:touch-pan-y max-md:touch-pinch-zoom max-md:scroll-mt-[calc(var(--bs-header-height,0px)+3.25rem)] max-md:px-4"
              ref={slide.frame}
            >
              {/* A finger below a short page slides it too. */}
              <div className="max-md:min-h-[60dvh]">
                {slide.panes.map((id) => (
                  <div data-pane={id} key={id}>
                    {id === SAVED_CATEGORY_ID ? (
                      <SavedVideos
                        collectionId={collectionId}
                        onCollection={setCollectionId}
                        onRemix={remix}
                        viewMode={viewMode}
                      />
                    ) : (
                      <ExploreFeed
                        apiKey={apiKey}
                        category={id}
                        key={search.round}
                        onCount={setCount}
                        onRemix={remix}
                        open={id === category && slide.panes.length === 1}
                        query={search.query}
                        scrollRef={scrollRef}
                        viewMode={viewMode}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </ScrollFadeEffect>
        </div>
      </PageLayout>
      {RELEASE_FEATURES.assistant && (
        <YoutubeAnalystPanel
          onClose={() => setAnalystOpen(false)}
          open={analystOpen}
        />
      )}
    </>
  );
}
