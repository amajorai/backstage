// The Styles page: videos whose editing the user likes, what was found in
// them, and the styles made from them.

import { Button } from "@repo/ui/button";
import { toast } from "@yusufceng1z/ding-react";
import { FileUp, FolderPlus, Link, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { runPresetTask } from "@/components/presets/run-preset-task";
import { FilterChip } from "@/components/shared/FilterChip";
import { Skeleton } from "@/components/shared/loading-skeleton";
import {
  click as playClick,
  dialogOpen as playDialogOpen,
  success as playSuccess,
} from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { useEditStylesStore } from "@/studio/presets/edit-style/edit-style-store";
import { AddLinksDialog } from "@/studio/references/components/add-links-dialog";
import {
  dropVideos,
  pickVideos,
} from "@/studio/references/components/add-videos";
import { openAddLinks } from "@/studio/references/components/links-ui-store";
import { ReferencesView } from "@/studio/references/components/references-view";
import { StylesView } from "@/studio/references/components/styles-view";
import { useVideoDrop } from "@/studio/references/components/use-video-drop";
import {
  readOpenStyle,
  readView,
  saveOpenStyle,
  saveView,
  type StylesView as View,
} from "@/studio/references/components/view-state";
import { WatchConsentDialog } from "@/studio/references/components/watch-consent-dialog";
import { useReferenceCollectionsStore } from "@/studio/references/references-store";
import { openStyleFile } from "@/studio/references/style-actions";

/** Rows for the loading state's layout; never shown as content. */
const SAMPLE_ROWS = ["Launch videos", "Short tutorials", "Interviews"];

const LoadingList = () => (
  <Skeleton label="Loading your reference videos" loading>
    <div className="flex flex-col gap-3">
      {SAMPLE_ROWS.map((name) => (
        <div
          className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4"
          key={name}
        >
          <p className="font-semibold text-sm">{name}</p>
          <p className="text-muted-foreground text-xs">3 videos</p>
        </div>
      ))}
    </div>
  </Skeleton>
);

export const StylesPage = () => {
  const collections = useReferenceCollectionsStore((state) => state.presets);
  const collectionsLoaded = useReferenceCollectionsStore(
    (state) => state.loaded
  );
  const collectionsLock = useReferenceCollectionsStore((state) => state.lock);
  const styles = useEditStylesStore((state) => state.presets);
  const stylesLoaded = useEditStylesStore((state) => state.loaded);
  const stylesLock = useEditStylesStore((state) => state.lock);
  const [view, setView] = useState(readView);
  const [openStyle, setOpenStyle] = useState(readOpenStyle);
  const [naming, setNaming] = useState(false);
  const loaded = collectionsLoaded && stylesLoaded;

  useEffect(() => {
    useReferenceCollectionsStore
      .getState()
      .load()
      .catch(() => undefined);
    useEditStylesStore
      .getState()
      .load()
      .catch(() => undefined);
  }, []);

  const show = (next: View) => {
    saveView(next);
    setView(next);
    setNaming(false);
  };

  const open = (styleId: string | null) => {
    saveOpenStyle(styleId);
    setOpenStyle(styleId);
  };

  const showStyle = (styleId: string) => {
    open(styleId);
    show("styles");
  };

  const importStyle = () =>
    runPresetTask(async () => {
      const style = await openStyleFile();
      if (style) {
        playSuccess();
        toast.success(`Added "${style.name}"`);
        showStyle(style.id);
      }
    }, "The style could not be imported");

  const startImport = () => {
    importStyle().catch(() => undefined);
  };

  const { over, handlers } = useVideoDrop(
    (files) => {
      show("references");
      dropVideos(null, files).catch(() => undefined);
    },
    !loaded || collectionsLock !== null
  );

  return (
    <div
      {...handlers}
      className={cn(
        "bs-under-header h-full overflow-y-auto px-5 pb-6 transition-colors",
        over && "bg-primary/5"
      )}
    >
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col">
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-6 pb-4">
          <div className="min-w-0">
            <h1 className="font-semibold text-lg">Styles</h1>
            <p className="text-[13px] text-muted-foreground">
              Video files are read on this computer. YouTube links go to Gemini
              only after you agree.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {view === "references" ? (
              <>
                <Button
                  disabled={!loaded || collectionsLock !== null || naming}
                  onClick={() => {
                    playClick();
                    setNaming(true);
                  }}
                  size="sm"
                  variant="ghost"
                >
                  <FolderPlus />
                  New collection
                </Button>
                <Button
                  disabled={!loaded || collectionsLock !== null}
                  onClick={() => {
                    playDialogOpen();
                    openAddLinks(null);
                  }}
                  size="sm"
                  variant="secondary"
                >
                  <Link />
                  Add links
                </Button>
                <Button
                  disabled={!loaded || collectionsLock !== null}
                  onClick={() => {
                    playClick();
                    pickVideos(null).catch(() => undefined);
                  }}
                  size="sm"
                >
                  <Plus />
                  Add videos
                </Button>
              </>
            ) : (
              <Button
                disabled={!loaded || stylesLock !== null}
                onClick={() => {
                  playClick();
                  startImport();
                }}
                size="sm"
                variant="secondary"
              >
                <FileUp />
                Import a style
              </Button>
            )}
          </div>
        </header>
        <nav aria-label="Lists" className="flex gap-1 pb-4">
          <FilterChip
            active={view === "references"}
            count={loaded ? collections.length : undefined}
            onClick={() => show("references")}
          >
            References
          </FilterChip>
          <FilterChip
            active={view === "styles"}
            count={loaded ? styles.length : undefined}
            onClick={() => show("styles")}
          >
            Styles
          </FilterChip>
        </nav>
        {loaded ? null : <LoadingList />}
        {loaded && view === "references" ? (
          <ReferencesView
            naming={naming}
            onNamingEnd={() => setNaming(false)}
            onStyleMade={(styleId, name) => {
              toast.success(`Made the style "${name}"`);
              showStyle(styleId);
            }}
          />
        ) : null}
        {loaded && view === "styles" ? (
          <StylesView onImport={startImport} onOpen={open} openId={openStyle} />
        ) : null}
      </div>
      <AddLinksDialog />
      <WatchConsentDialog />
    </div>
  );
};
