import type { Dispatch, SetStateAction } from "react";
import { GeneratedImageGrid } from "@/components/gemini/GeneratedImageGrid";
import { GeneratedImageViewer } from "@/components/gemini/generated-image-viewer";
import type { GeneratedImage } from "@/lib/image-generation";
import { withItem } from "@/lib/toggle-in-set";

interface ResultsAreaProps {
  canvasHeight: number;
  canvasWidth: number;
  images: GeneratedImage[];
  inputPreviewUrl: string | null;
  onSelectedIndicesChange: Dispatch<SetStateAction<Set<number>>>;
  onViewingIndexChange: Dispatch<SetStateAction<number>>;
  selectedIndices: Set<number>;
  /** Offers the picture that went in for comparison. */
  showInput: boolean;
  viewingIndex: number;
}

/** The generated images, else the picture that goes in, else a hint. */
export function ResultsArea({
  canvasHeight,
  canvasWidth,
  images,
  inputPreviewUrl,
  onSelectedIndicesChange,
  onViewingIndexChange,
  selectedIndices,
  showInput,
  viewingIndex,
}: ResultsAreaProps) {
  if (images.length > 0) {
    return (
      <div className="flex h-full w-full flex-col gap-4">
        <GeneratedImageViewer
          images={images}
          inputUrl={showInput ? inputPreviewUrl : null}
          onViewingIndexChange={onViewingIndexChange}
          viewingIndex={viewingIndex}
        />
        <GeneratedImageGrid
          images={images}
          onDeselectAll={() => onSelectedIndicesChange(new Set())}
          onSelectAll={() => onSelectedIndicesChange(new Set(images.keys()))}
          onToggleSelection={(i) =>
            onSelectedIndicesChange((prev) => withItem(prev, i, !prev.has(i)))
          }
          onViewingIndexChange={onViewingIndexChange}
          selectedIndices={selectedIndices}
          viewingIndex={viewingIndex}
        />
      </div>
    );
  }
  if (inputPreviewUrl) {
    return (
      <div className="max-h-full max-w-full overflow-hidden rounded-lg border border-border">
        {/* biome-ignore lint/performance/noImgElement: a picture made in the app, in a Vite app with no image optimiser. */}
        <img
          alt="Input"
          className="h-auto max-h-[70vh] w-auto object-contain"
          draggable={false}
          height={canvasHeight}
          src={inputPreviewUrl}
          width={canvasWidth}
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-2 text-muted-foreground text-sm">
      <span>Enter a prompt to generate an image</span>
    </div>
  );
}
