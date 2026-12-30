// One project of the gallery that can be sent along.
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { SkeletonBox } from "@/components/shared/loading-skeleton";
import { select as playSelect } from "@/lib/sounds";

export function ProjectThumbnailCheckbox({
  id,
  name,
  previewUrl,
  isSelected,
  isLoading,
  onToggle,
  loadPreview,
}: {
  id: string;
  name: string;
  previewUrl?: string;
  isSelected: boolean;
  isLoading: boolean;
  onToggle: (id: string, selected: boolean) => void;
  loadPreview: (id: string) => Promise<string | null>;
}) {
  const [preview, setPreview] = useState<string | null>(previewUrl ?? null);
  const [isPreviewLoaded, setIsPreviewLoaded] = useState(false);

  useEffect(() => {
    if (preview) {
      return;
    }
    let cancelled = false;
    loadPreview(id).then((url) => {
      if (!cancelled) {
        setPreview(url);
        setIsPreviewLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [id, preview, loadPreview]);

  const isWaiting = isLoading || !isPreviewLoaded;

  return (
    <button
      aria-pressed={isSelected}
      className={`relative aspect-video w-full cursor-pointer overflow-hidden rounded border-2 transition-colors ${
        isSelected ? "border-primary" : "border-transparent hover:border-border"
      }`}
      onClick={() => {
        playSelect();
        onToggle(id, !isSelected);
      }}
      title={name}
      type="button"
    >
      {preview && (
        // biome-ignore lint/performance/noImgElement: a local gallery image, in a Vite app with no image optimiser.
        <img
          alt={name}
          className="h-full w-full object-cover"
          draggable={false}
          height={90}
          src={preview}
          width={160}
        />
      )}
      {!preview && isWaiting && (
        <SkeletonBox height="100%" radius={0} width="100%" />
      )}
      {!(preview || isWaiting) && (
        <div className="flex h-full w-full items-center justify-center bg-muted">
          <span className="text-[10px] text-muted-foreground">No preview</span>
        </div>
      )}
      {isSelected && (
        <div className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-primary">
          <Check className="size-2.5 text-primary-foreground" strokeWidth={4} />
        </div>
      )}
    </button>
  );
}
