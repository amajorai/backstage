import { buttonVariants } from "@repo/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import { ArrowLeft, Settings, Sparkles } from "lucide-react";
import {
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useState,
} from "react";
import { EmptyState } from "@/components/gallery/EmptyState";
import { CharacterSetSection } from "@/components/gemini/character-set-section";
import { EditorInputSection } from "@/components/gemini/editor-input-section";
import { GeminiPromptPanel } from "@/components/gemini/GeminiPromptPanel";
import { GalleryInputSection } from "@/components/gemini/gallery-input-section";
import { GenerateToolbar } from "@/components/gemini/generate-toolbar";
import { RemixSourceSection } from "@/components/gemini/remix-source-section";
import { ResultsArea } from "@/components/gemini/results-area";
import { SaveImagesFooter } from "@/components/gemini/save-images-footer";
import { ResizablePanel } from "@/components/ui/resizable-panel";
import { useCharacterSet } from "@/hooks/use-character-set";
import { useEditorInput } from "@/hooks/use-editor-input";
import { useFullImages } from "@/hooks/use-full-images";
import { useImageGeneration } from "@/hooks/use-image-generation";
import { estimateRouteCost, useImageRoute } from "@/hooks/use-image-route";
import { useRemixSource } from "@/hooks/use-remix-source";
import { buildAutoPrompt } from "@/lib/image-generation";
import { click as playClick } from "@/lib/sounds";
import { withItem } from "@/lib/toggle-in-set";
import type { Layer } from "@/stores/use-editor-store";

interface GeminiImagePageProps {
  editorLayers: Layer[] | null;
  canvasWidth: number;
  canvasHeight: number;
  onClose: () => void;
  onSettings: () => void;
  onSaveAsLayer?: (dataUrl: string) => void;
  onSaveAsImage: (dataUrl: string) => void | Promise<void>;
  remixSourceUrl?: string;
  remixTitle?: string;
  fullPage?: boolean;
  onGenerationComplete?: (args: {
    images: string[];
    prompt: string;
    autoPrompt: string;
    model: string;
  }) => void;
}

/** The bar under a full page, with the way back. */
function BottomBar({
  children,
  onClose,
}: {
  children?: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="px-3 pt-2 pb-3">
      <div className="bs-island bs-island-pill relative flex h-11 items-center gap-2 px-4">
        <button
          aria-label="Back"
          className={buttonVariants({ size: "icon-sm", variant: "ghost" })}
          onClick={() => {
            playClick();
            onClose();
          }}
          type="button"
        >
          <ArrowLeft className="size-4" />
        </button>
        {children && (
          <>
            <div className="mx-1 h-4 w-px bg-border" />
            {children}
          </>
        )}
      </div>
    </div>
  );
}

interface PanelHeaderProps {
  onClose: () => void;
  /** Null while nothing is generated. */
  progress: { current: number; total: number } | null;
  selectedCount: number;
  title: string | undefined;
}

function PanelHeader({
  onClose,
  progress,
  selectedCount,
  title,
}: PanelHeaderProps) {
  return (
    <div className="flex h-12 shrink-0 items-center px-4">
      <Tooltip>
        <TooltipTrigger
          aria-label="Back"
          className={buttonVariants({
            size: "icon-sm",
            variant: "ghost",
          })}
          onClick={() => {
            playClick();
            onClose();
          }}
        >
          <ArrowLeft className="size-4" />
        </TooltipTrigger>
        <TooltipContent>Back</TooltipContent>
      </Tooltip>
      {title && (
        <span className="ml-2 truncate text-muted-foreground text-xs">
          Remixing: {title}
        </span>
      )}
      {progress && progress.total > 1 && (
        <span className="text-muted-foreground text-xs">
          {progress.current}/{progress.total} generated
        </span>
      )}
      {selectedCount > 0 && (
        <span className="text-muted-foreground text-xs">
          {selectedCount} selected
        </span>
      )}
    </div>
  );
}

interface ProviderNeededProps {
  onClose: () => void;
  onSettings: () => void;
  reason: string | null | undefined;
}

/** The whole page while no image provider is set up. */
function ProviderNeeded({ onClose, onSettings, reason }: ProviderNeededProps) {
  return (
    <>
      <div className="bs-stage" data-dialog-container="active">
        <EmptyState
          action={{
            icon: <Settings className="size-4" />,
            label: "Open Settings",
            onClick: onSettings,
          }}
          description={
            reason ??
            "Add a key for an image provider in Settings to generate images with AI."
          }
          icon={<Sparkles className="size-10" />}
          title="AI image provider needed"
        />
      </div>
      <BottomBar onClose={onClose} />
    </>
  );
}

/** The arrow keys walk through the generated images. */
function useArrowKeys(
  count: number,
  setViewingIndex: Dispatch<SetStateAction<number>>
): void {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (count <= 1 || (e.target as HTMLElement).tagName === "TEXTAREA") {
        return;
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        setViewingIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        setViewingIndex((i) => Math.min(count - 1, i + 1));
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [count, setViewingIndex]);
}

interface InputCounts {
  /** Null outside the editor. */
  editorCount: number | null;
  projectCount: number;
  remixDataUrl: string | null;
  /** Null unless generated images are sent again. */
  reusedCount: number | null;
}

/** How many images go along with the prompt. */
function countInputs({
  editorCount,
  projectCount,
  remixDataUrl,
  reusedCount,
}: InputCounts): number {
  return reusedCount ?? editorCount ?? projectCount + (remixDataUrl ? 1 : 0);
}

export function GeminiImagePage({
  editorLayers,
  canvasWidth,
  canvasHeight,
  onClose,
  onSettings,
  onSaveAsLayer,
  onSaveAsImage,
  remixSourceUrl,
  remixTitle,
  fullPage = false,
  onGenerationComplete,
}: GeminiImagePageProps) {
  const isEditorMode = editorLayers !== null;

  // The provider and model chosen for images in Settings > AI.
  const {
    imageRoute,
    routeError,
    routeChecked,
    model,
    setModel,
    modelChoices,
  } = useImageRoute();
  const [prompt, setPrompt] = useState("");
  const [generationCount, setGenerationCount] = useState(1);
  const { error, generate, images, isGenerating, progress, setError } =
    useImageGeneration();
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(
    new Set()
  );
  const [viewingIndex, setViewingIndex] = useState(0);
  const [reuseSelected, setReuseSelected] = useState(false);

  // What is sent along with the prompt
  const editorInput = useEditorInput(editorLayers, {
    height: canvasHeight,
    width: canvasWidth,
  });
  const [projectIds, setProjectIds] = useState<ReadonlySet<string>>(new Set());
  const projects = useFullImages(projectIds);
  const remix = useRemixSource(remixSourceUrl);
  const characterSet = useCharacterSet();

  useArrowKeys(images.length, setViewingIndex);

  const isReusing = reuseSelected && selectedIndices.size > 0;

  const collectInputs = async (): Promise<string[]> => {
    if (isReusing) {
      return images.filter((_, i) => selectedIndices.has(i)).map((i) => i.url);
    }
    return isEditorMode ? await editorInput.render() : projects.urls;
  };

  const handleGenerate = async () => {
    if (!imageRoute) {
      setError(routeError ?? "Pick a provider for images in Settings > AI");
      return;
    }
    const inputImages = [
      ...(remix.dataUrl ? [remix.dataUrl] : []),
      ...(await collectInputs()),
      ...characterSet.urls,
    ];
    const autoPrompt = buildAutoPrompt({
      hasRemix: Boolean(remixSourceUrl),
      hasCharacterSet: characterSet.urls.length > 0,
      hasInputImages: inputImages.length > 0,
    });
    if (!(autoPrompt || prompt.trim())) {
      setError("Please enter a prompt");
      return;
    }

    setSelectedIndices(new Set());
    setViewingIndex(0);
    const made = await generate({
      count: generationCount,
      inputImages,
      model: { providerId: imageRoute.providerId, modelId: model },
      prompt: [autoPrompt, prompt.trim()].filter(Boolean).join(" "),
    });
    setReuseSelected(false);
    if (made.length > 0) {
      onGenerationComplete?.({ images: made, prompt, autoPrompt, model });
    }
  };

  const hasApiKey = imageRoute !== null;
  const hasImages = images.length > 0;
  const selectedCount = hasImages ? selectedIndices.size : 0;
  const inputPreviewUrl = remixSourceUrl
    ? remix.dataUrl
    : editorInput.previewUrl;

  const inputCount = countInputs({
    editorCount: isEditorMode ? editorInput.count : null,
    projectCount: projectIds.size,
    remixDataUrl: remix.dataUrl,
    reusedCount: isReusing ? selectedIndices.size : null,
  });
  // The prompt can come from the pictures alone
  const hasAutoPrompt = [
    remixSourceUrl,
    characterSet.selectedIds.size,
    isEditorMode ? editorInput.mode !== "none" : projectIds.size,
  ].some(Boolean);

  if (fullPage && routeChecked && !hasApiKey) {
    return (
      <ProviderNeeded
        onClose={onClose}
        onSettings={onSettings}
        reason={routeError}
      />
    );
  }

  const inputSection = (
    <>
      {remixSourceUrl && (
        <RemixSourceSection
          dataUrl={remix.dataUrl}
          isLoading={remix.isLoading}
          title={remixTitle}
        />
      )}
      {isEditorMode ? (
        <EditorInputSection input={editorInput} />
      ) : (
        <GalleryInputSection
          isLoading={projects.isLoading}
          onToggle={(id, selected) =>
            setProjectIds((prev) => withItem(prev, id, selected))
          }
          selectedIds={projectIds}
        />
      )}
      <CharacterSetSection characterSet={characterSet} />
    </>
  );

  const toolbar = (
    <GenerateToolbar
      canGenerate={hasApiKey && (hasAutoPrompt || prompt.trim() !== "")}
      count={generationCount}
      estimatedCost={estimateRouteCost(
        imageRoute,
        model,
        generationCount,
        Math.ceil(prompt.length / 4) || 25,
        inputCount + characterSet.selectedIds.size
      )}
      isGenerating={isGenerating}
      model={model}
      modelChoices={modelChoices}
      onCountChange={setGenerationCount}
      onGenerate={handleGenerate}
      onModelChange={setModel}
      onReuseSelectedChange={setReuseSelected}
      progress={progress}
      reuseSelected={reuseSelected}
      selectedCount={selectedCount}
    />
  );

  return (
    <>
      <div
        className={fullPage ? "bs-stage" : "flex h-full flex-col bg-background"}
        data-dialog-container={fullPage ? "active" : undefined}
      >
        {/* Panel mode only: a full page has the way back in its bar */}
        {!fullPage && (
          <PanelHeader
            onClose={onClose}
            progress={isGenerating ? progress : null}
            selectedCount={selectedCount}
            title={remixTitle}
          />
        )}

        <div className="flex flex-1 overflow-hidden">
          <ResizablePanel
            defaultWidth={320}
            maxWidth={560}
            minWidth={200}
            side="left"
          >
            <div className="flex h-full flex-col">
              <div className="min-h-0 flex-1">
                <GeminiPromptPanel
                  error={error}
                  hasApiKey={hasApiKey}
                  inputSection={inputSection}
                  isGenerating={isGenerating}
                  onPromptChange={setPrompt}
                  onSettings={onSettings}
                  prompt={prompt}
                />
              </div>
            </div>
          </ResizablePanel>

          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="relative flex flex-1 items-center justify-center overflow-auto bg-background p-6">
              <ResultsArea
                canvasHeight={canvasHeight}
                canvasWidth={canvasWidth}
                images={images}
                inputPreviewUrl={inputPreviewUrl}
                onSelectedIndicesChange={setSelectedIndices}
                onViewingIndexChange={setViewingIndex}
                selectedIndices={selectedIndices}
                showInput={inputCount === 1}
                viewingIndex={viewingIndex}
              />
            </div>

            {hasImages && (
              <SaveImagesFooter
                images={images}
                onSaveAsImage={onSaveAsImage}
                onSaveAsLayer={onSaveAsLayer}
                onSaved={onClose}
                selectedIndices={selectedIndices}
              />
            )}
          </div>
        </div>

        {!fullPage && (
          <div className="flex shrink-0 items-center gap-2 border-border border-t bg-background px-4 py-2">
            {toolbar}
          </div>
        )}
      </div>
      {fullPage && <BottomBar onClose={onClose}>{toolbar}</BottomBar>}
    </>
  );
}
