// The picture on show: next to its input when there is one, with arrows.
import { Button } from "@repo/ui/button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  CompareSlider,
  CompareSliderAfter,
  CompareSliderBefore,
  CompareSliderHandle,
} from "@/components/ui/compare-slider";
import type { GeneratedImage } from "@/lib/image-generation";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface GeneratedImageViewerProps {
  images: GeneratedImage[];
  /** The one input picture to compare with, if there is exactly one. */
  inputUrl: string | null;
  onViewingIndexChange: (index: number) => void;
  viewingIndex: number;
}

const BADGE =
  "pointer-events-none absolute top-3 z-30 rounded-md border border-border bg-background/80 px-2 py-1 font-medium text-xs backdrop-blur-sm";

function Picture({ alt, src }: { alt: string; src: string | undefined }) {
  return (
    // biome-ignore lint/performance/noImgElement: a generated image, in a Vite app with no image optimiser.
    <img
      alt={alt}
      className="h-full w-full object-contain"
      draggable={false}
      height={720}
      src={src}
      width={1280}
    />
  );
}

export function GeneratedImageViewer({
  images,
  inputUrl,
  onViewingIndexChange,
  viewingIndex,
}: GeneratedImageViewerProps) {
  const url = images[viewingIndex]?.url;
  const hasSeveral = images.length > 1;
  const step = (by: number) => {
    playClick();
    onViewingIndexChange(viewingIndex + by);
  };
  const version = (
    <span className={cn(BADGE, "right-3")}>
      Version {hasSeveral ? viewingIndex + 1 : ""}
    </span>
  );

  return (
    <div className="relative flex-1">
      {inputUrl ? (
        <CompareSlider className="h-full w-full overflow-hidden rounded-lg border border-border">
          <CompareSliderAfter>
            <Picture alt="Generated" src={url} />
          </CompareSliderAfter>
          <CompareSliderBefore>
            <Picture alt="Input" src={inputUrl} />
          </CompareSliderBefore>
          <CompareSliderHandle />
          <span className={cn(BADGE, "left-3")}>Input</span>
          {version}
        </CompareSlider>
      ) : (
        <div className="relative h-full w-full overflow-hidden rounded-lg border border-border">
          <Picture alt="Generated" src={url} />
          {version}
        </div>
      )}

      {hasSeveral && (
        <>
          <Button
            aria-label="Previous image"
            className="absolute top-1/2 left-4 -translate-y-1/2"
            disabled={viewingIndex === 0}
            onClick={() => step(-1)}
            size="icon"
            variant="secondary"
          >
            <ChevronLeft className="size-5" />
          </Button>
          <Button
            aria-label="Next image"
            className="absolute top-1/2 right-4 -translate-y-1/2"
            disabled={viewingIndex === images.length - 1}
            onClick={() => step(1)}
            size="icon"
            variant="secondary"
          >
            <ChevronRight className="size-5" />
          </Button>
        </>
      )}
    </div>
  );
}
