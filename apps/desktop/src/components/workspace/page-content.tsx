// What a page tab shows. Home is not here: the gallery has its own pane that
// never unmounts. Settings is not here either: it is a dialog.
import { lazy } from "react";
import type { Page } from "@/App";
import type { AiGenerate } from "@/hooks/use-ai-generate";
import { openSettings } from "@/stores/use-settings-dialog-store";
import { useTabsStore } from "@/stores/use-tabs-store";

const AiProjectPage = lazy(() =>
  import("@/components/AiProjectPage").then((m) => ({
    default: m.AiProjectPage,
  }))
);
const AiProjectsGallery = lazy(() =>
  import("@/components/AiProjectsGallery").then((m) => ({
    default: m.AiProjectsGallery,
  }))
);
const ArchivePage = lazy(() =>
  import("@/components/ArchivePage").then((m) => ({ default: m.ArchivePage }))
);
const ExplorePage = lazy(() =>
  import("@/components/ExplorePage").then((m) => ({ default: m.ExplorePage }))
);
const GeminiImagePage = lazy(() =>
  import("@/components/GeminiImagePage").then((m) => ({
    default: m.GeminiImagePage,
  }))
);
const MyChannelPage = lazy(() =>
  import("@/components/MyChannelPage").then((m) => ({
    default: m.MyChannelPage,
  }))
);
const StylesPage = lazy(() =>
  import("@/studio/references/components/styles-page").then((m) => ({
    default: m.StylesPage,
  }))
);
const TrashPage = lazy(() =>
  import("@/components/TrashPage").then((m) => ({ default: m.TrashPage }))
);

interface PageContentProps {
  aiGenerate: AiGenerate;
  onOpenAiProject: (id: string | null) => void;
  openAiProjectId: string | null;
  page: Page;
}

export function PageContent({
  aiGenerate,
  onOpenAiProject,
  openAiProjectId,
  page,
}: PageContentProps) {
  const openPageTab = useTabsStore((s) => s.openPageTab);

  switch (page) {
    case "ai-generate":
      return (
        <GeminiImagePage
          canvasHeight={aiGenerate.canvasHeight}
          canvasWidth={aiGenerate.canvasWidth}
          editorLayers={null}
          fullPage
          onClose={aiGenerate.close}
          onSaveAsImage={aiGenerate.saveAsImage}
          onSaveAsLayer={undefined}
          onSettings={() => openSettings("ai")}
          remixSourceUrl={aiGenerate.remixSourceUrl ?? undefined}
          remixTitle={aiGenerate.remixTitle ?? undefined}
        />
      );
    case "ai-projects":
      return (
        <div className="bs-stage" data-dialog-container="active">
          {openAiProjectId ? (
            <AiProjectPage
              onClose={() => onOpenAiProject(null)}
              onSettings={() => openSettings("ai")}
              projectId={openAiProjectId}
            />
          ) : (
            <AiProjectsGallery onOpenProject={(id) => onOpenAiProject(id)} />
          )}
        </div>
      );
    case "styles":
      return (
        <div className="bs-stage" data-dialog-container="active">
          <StylesPage />
        </div>
      );
    case "explore":
      return (
        <ExplorePage
          onClose={() => openPageTab("gallery")}
          onRemix={aiGenerate.openFromRemix}
          onSettings={() => openSettings("discovery")}
        />
      );
    case "my-channel":
      return (
        <MyChannelPage
          onClose={() => openPageTab("gallery")}
          onRemix={aiGenerate.openFromRemix}
          onSettings={() => openSettings("discovery")}
        />
      );
    case "trash":
      return <TrashPage onClose={() => openPageTab("gallery")} />;
    case "archive":
      return <ArchivePage onClose={() => openPageTab("gallery")} />;
    default:
      return null;
  }
}
