import { toast } from "@yusufceng1z/ding-react";
import { useRef } from "react";
import { AddColorBackgroundDialog } from "@/components/editor/AddColorBackgroundDialog";
import { BgRemovalPreprocessDialog } from "@/components/editor/BgRemovalPreprocessDialog";
import { EditorFooter } from "@/components/editor/EditorFooter";
import { EditorToolbar } from "@/components/editor/EditorToolbar";
import { EditorHeader } from "@/components/editor/editor-header";
import { CanvasArea } from "@/components/editor/image-editor/canvas-area";
import { CarouselDialog } from "@/components/editor/image-editor/carousel-dialog";
import { EditorPanels } from "@/components/editor/image-editor/editor-panels";
import {
  LeaveQuestion,
  RecoverQuestion,
} from "@/components/editor/image-editor/editor-questions";
import { useAddImages } from "@/components/editor/image-editor/use-add-images";
import {
  asksBeforeBgRemoval,
  selectedImage,
  useAiEdits,
} from "@/components/editor/image-editor/use-ai-edits";
import { useCanvasView } from "@/components/editor/image-editor/use-canvas-view";
import { useEditorDialog } from "@/components/editor/image-editor/use-editor-dialog";
import { useEditorDocument } from "@/components/editor/image-editor/use-editor-document";
import { useEditorShortcuts } from "@/components/editor/image-editor/use-editor-shortcuts";
import { QuickAiEditDialog } from "@/components/editor/QuickAiEditDialog";
import { GalleryPicker } from "@/components/GalleryPicker";
import { RELEASE_FEATURES } from "@/lib/release-features";
import {
  useEditorStore,
  useEditorStoreApi,
} from "@/stores/editor-store-context";
import type { EditorSnapshot } from "@/stores/use-editor-store";
import {
  type ThumbnailItem,
  useGalleryStore,
} from "@/stores/use-gallery-store";

interface ImageEditorProps {
  onAiGenerate: () => void;
  onClose: () => void;
  onExport: () => void;
  onOpenSettings: () => void;
  snapshot: EditorSnapshot | null;
  tabId: string;
  thumbnail: ThumbnailItem;
}

/** The editor of one image tab, with the store of that tab. */
export function ImageEditor({
  onAiGenerate,
  onClose,
  onExport,
  onOpenSettings,
  snapshot,
  tabId,
  thumbnail,
}: ImageEditorProps) {
  const editorStore = useEditorStoreApi();
  const setCanvasSize = useEditorStore((s) => s.setCanvasSize);
  const addThumbnail = useGalleryStore((s) => s.addThumbnail);
  const exportRef = useRef<(() => string) | null>(null);
  const project = useEditorDocument({ exportRef, snapshot, tabId, thumbnail });
  const { canvasSize, hasUnsavedChanges, recovery } = project;
  const view = useCanvasView(tabId, canvasSize);
  const edits = useAiEdits();
  const images = useAddImages();
  const dialog = useEditorDialog();
  const iconPicker = dialog.control("icon");
  const logoPicker = dialog.control("logo");

  const removeBackground = async () => {
    if (selectedImage(editorStore) && (await asksBeforeBgRemoval())) {
      dialog.open("bg-removal");
    } else {
      await edits.removeBackground();
    }
  };

  const saveLayerAsImage = () => {
    const layer = selectedImage(editorStore);
    if (layer) {
      addThumbnail(layer.dataUrl, `${layer.name} (Saved)`);
      toast.success("Layer saved as new thumbnail");
    }
  };

  useEditorShortcuts(tabId, {
    aiGenerate: onAiGenerate,
    export: onExport,
    open: dialog.open,
    removeBackground,
    save: project.save,
    saveLayerAsImage,
    smartCrop: edits.smartCrop,
  });

  return (
    <div
      className="relative flex h-full flex-col gap-2 px-3 pb-3"
      {...images.dropZone}
    >
      {images.isDraggingFiles && (
        <div className="pointer-events-none absolute inset-0 z-[200] flex flex-col items-center justify-center gap-3 border-2 border-primary border-dashed bg-background/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-2">
            <p className="font-medium text-primary text-sm">
              Drop images to add to canvas
            </p>
            <p className="text-muted-foreground text-xs">
              Also saves to gallery
            </p>
          </div>
        </div>
      )}
      <EditorHeader
        hasUnsavedChanges={hasUnsavedChanges}
        onClose={onClose}
        onNameChange={project.rename}
        onOpenSettings={onOpenSettings}
        onOpenTimeline={project.isLoading ? undefined : project.openTimeline}
        onShowConfirmClose={() => dialog.open("confirm-close")}
        projectName={project.name}
      />
      <div className="@container/editor flex min-h-0 flex-1 gap-3 overflow-hidden">
        <EditorToolbar
          isProcessing={edits.isProcessing}
          onAddColorBackground={() => dialog.open("color-background")}
          onAddIcon={images.addIcon}
          onAddImage={() => dialog.open("gallery")}
          onAiGenerate={onAiGenerate}
          onGenerateCarousel={() => dialog.open("carousel")}
          onQuickAiEdit={() => dialog.open("quick-ai-edit")}
          onRemoveBackground={removeBackground}
          onSaveLayerAsImage={saveLayerAsImage}
          onShowIconPickerChange={iconPicker.onOpenChange}
          onShowLogoPickerChange={logoPicker.onOpenChange}
          onSmartCrop={edits.smartCrop}
          onUpscaleLayer={edits.upscale}
          showIconPicker={iconPicker.open}
          showLogoPicker={logoPicker.open}
        />
        <div className="flex min-w-38 flex-[1_1_22rem] flex-col gap-2 overflow-hidden">
          <CanvasArea
            canvasSize={canvasSize}
            exportRef={exportRef}
            view={view}
          />
          <EditorFooter
            canvasSize={canvasSize}
            editorViewMode={view.mode}
            hasUnsavedChanges={hasUnsavedChanges}
            isSaving={project.isSaving}
            onCanvasSizeChange={(size) =>
              setCanvasSize(size.width, size.height)
            }
            onEditorViewModeChange={view.setMode}
            onExport={onExport}
            onSave={project.save}
            onSaveAsNew={project.saveAsNew}
            onZoomFit={view.zoomFit}
            onZoomIn={view.zoomIn}
            onZoomOut={view.zoomOut}
            zoom={view.zoom}
          />
        </div>
        <EditorPanels projectId={project.projectId} />
      </div>

      <AddColorBackgroundDialog
        {...dialog.control("color-background")}
        isProcessing={edits.isProcessing}
        onConfirm={(color, extraPrompt) => {
          dialog.close();
          edits.addColorBackground(color, extraPrompt);
        }}
      />
      <QuickAiEditDialog
        {...dialog.control("quick-ai-edit")}
        onConfirm={(prompt) => {
          dialog.close();
          edits.editWithPrompt(prompt);
        }}
      />
      <BgRemovalPreprocessDialog
        {...dialog.control("bg-removal")}
        onConfirm={(geminiColor, geminiPrompt) => {
          dialog.close();
          edits.removeBackground({
            forceRemove: true,
            geminiColor,
            geminiPrompt,
          });
        }}
      />
      {RELEASE_FEATURES.carouselGenerator && (
        <CarouselDialog {...dialog.control("carousel")} run={edits.run} />
      )}
      {dialog.control("gallery").open && (
        <GalleryPicker
          onClose={dialog.close}
          onSelect={(dataUrl) => {
            dialog.close();
            images.addImage(dataUrl);
          }}
        />
      )}
      <LeaveQuestion {...dialog.control("confirm-close")} onLeave={onClose} />
      <RecoverQuestion
        onDiscard={recovery.discard}
        onOpenChange={recovery.dismiss}
        onRecover={recovery.recover}
        open={recovery.isFound}
      />
    </div>
  );
}
