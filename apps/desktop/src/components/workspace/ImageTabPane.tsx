import { lazy, Suspense } from "react";
import { arrowKeysMoveLayers } from "@/components/editor/image-editor/arrow-keys";
import { ResizablePanel } from "@/components/ui/resizable-panel";
import { PageFallback } from "@/components/workspace/PageFallback";
import { WorkspacePane } from "@/components/workspace/Workspace";
import { EditorStoreProvider } from "@/stores/editor-store-context";
import { peekEditorStore } from "@/stores/editor-store-registry";
import type { Layer } from "@/stores/use-editor-store";
import type { ThumbnailItem } from "@/stores/use-gallery-store";
import { openSettings } from "@/stores/use-settings-dialog-store";
import type { ProjectTabEntry } from "@/stores/use-tabs-store";

const GeminiImagePage = lazy(() =>
  import("@/components/GeminiImagePage").then((m) => ({
    default: m.GeminiImagePage,
  }))
);
const ImageEditor = lazy(() =>
  import("@/components/ImageEditor").then((m) => ({ default: m.ImageEditor }))
);

/** The right panel of an image tab: AI generate. */
export interface EditorRightPanel {
  kind: "ai-generate";
  /** The image tab that opened it; it shows in that tab's pane only. */
  tabId: string;
}

/** What the AI generate panel of an editor starts from. */
export interface EditorAiPanelProps {
  canvasWidth: number;
  canvasHeight: number;
  editorLayers: Layer[] | null;
  onClose: () => void;
  onSaveAsImage: (dataUrl: string) => Promise<void>;
}

interface ImageTabPaneProps {
  tab: ProjectTabEntry;
  thumbnail: ThumbnailItem;
  /** The tab is on screen (alone or in a split). */
  visible: boolean;
  /** The right panel when this tab opened it, else null. */
  rightPanel: EditorRightPanel["kind"] | null;
  ai: EditorAiPanelProps;
  onAiGenerate: (tabId: string) => void;
  onClose: () => void;
  onExport: (thumbnail: ThumbnailItem, tabId: string) => void;
}

/** One press moves the layers of the tab or changes the picture, never both. */
const areArrowKeysTaken = (tabId: string): boolean => {
  const store = peekEditorStore(tabId);
  return store ? arrowKeysMoveLayers(store.getState()) : false;
};

/** A generated image goes in as a new layer of the tab whose panel made it. */
const addGeneratedLayer = (tabId: string, dataUrl: string) => {
  const img = new window.Image();
  img.onload = () => {
    peekEditorStore(tabId)
      ?.getState()
      .addImageLayer(dataUrl, img.width, img.height);
  };
  img.src = dataUrl;
};

/**
 * One image tab's pane: its own editor (with its own store, given to the
 * whole tree by the provider) and, when this tab opened it, the AI panel.
 * Two image tabs in a split are two of these side by side.
 */
export function ImageTabPane({
  tab,
  thumbnail,
  visible,
  rightPanel,
  ai,
  onAiGenerate,
  onClose,
  onExport,
}: ImageTabPaneProps) {
  return (
    <WorkspacePane tabId={tab.id}>
      <EditorStoreProvider tabId={tab.id}>
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div
            className="bs-stage min-w-0 basis-132"
            data-dialog-container={visible ? "active" : undefined}
          >
            <Suspense fallback={visible ? <PageFallback bare /> : null}>
              <ImageEditor
                onAiGenerate={() => onAiGenerate(tab.id)}
                onClose={onClose}
                onExport={() => onExport(thumbnail, tab.id)}
                onOpenSettings={() => openSettings()}
                snapshot={tab.snapshot}
                tabId={tab.id}
                thumbnail={thumbnail}
              />
            </Suspense>
          </div>

          {rightPanel && (
            <ResizablePanel
              className="bs-island bs-island-panel bs-side-in mr-3 mb-3 ml-1 min-w-[400px] shrink-[1000]"
              defaultWidth={600}
              maxWidth={1100}
              minWidth={400}
              side="right"
            >
              <Suspense fallback={<PageFallback bare />}>
                <div className="flex h-full flex-col overflow-hidden">
                  <GeminiImagePage
                    areArrowKeysTaken={() => areArrowKeysTaken(tab.id)}
                    canvasHeight={ai.canvasHeight}
                    canvasWidth={ai.canvasWidth}
                    editorLayers={ai.editorLayers}
                    onClose={ai.onClose}
                    onSaveAsImage={ai.onSaveAsImage}
                    onSaveAsLayer={(dataUrl) =>
                      addGeneratedLayer(tab.id, dataUrl)
                    }
                    onSettings={() => openSettings("ai")}
                  />
                </div>
              </Suspense>
            </ResizablePanel>
          )}
        </div>
      </EditorStoreProvider>
    </WorkspacePane>
  );
}
