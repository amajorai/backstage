import { Button } from "@repo/ui/button";
import {
  GitBranch,
  ImageOff,
  ImagePlus,
  Maximize2,
  Sprout,
} from "lucide-react";
import { useState } from "react";
import { ImageLightbox } from "@/components/agent-elements/image-lightbox";
import { SkeletonBox } from "@/components/shared/loading-skeleton";
import type { AiGenerationNode } from "@/lib/ai-project-storage";
import {
  click as playClick,
  dialogClose as playDialogClose,
  dialogOpen as playDialogOpen,
} from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface SessionSourceCardProps {
  /** The generation branched from, or null for a new tree. */
  node: AiGenerationNode | null;
  /** Its images; undefined while they load. */
  images: (string | null)[] | undefined;
  imageIndex: number;
  /** True when the session has no generation yet. */
  isFirst: boolean;
  onPick: (imageIndex: number) => void;
  onNewTree: () => void;
  onSaveToGallery: (image: string) => Promise<void>;
}

/**
 * What the next generation starts from: the picked image of the picked
 * generation (a branch), or nothing (a new tree).
 */
export function SessionSourceCard({
  node,
  images,
  imageIndex,
  isFirst,
  onPick,
  onNewTree,
  onSaveToGallery,
}: SessionSourceCardProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  if (!node) {
    return (
      <div className="flex items-start gap-2.5 rounded-lg bg-muted/50 p-3 text-xs">
        <Sprout className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <p className="min-w-0 text-muted-foreground leading-relaxed">
          {isFirst
            ? "Describe the first image. Each image you make becomes a step in the tree, and you can branch from any of them."
            : "The next image starts a new tree from nothing. Pick an image in the tree to branch from it instead."}
        </p>
      </div>
    );
  }

  const image = images?.[imageIndex] ?? null;
  const prompt = (node.prompt || node.autoPrompt).trim();

  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center gap-1.5 font-medium text-xs">
        <GitBranch className="size-3.5 text-primary" />
        Branching from
        {node.imageCount > 1 && (
          <span className="font-normal text-muted-foreground">
            image {imageIndex + 1} of {node.imageCount}
          </span>
        )}
      </div>

      <div className="relative w-full overflow-hidden rounded-lg bg-muted">
        <SourceImage
          image={image}
          loading={images === undefined}
          onOpen={() => {
            playDialogOpen();
            setLightboxOpen(true);
          }}
        />
      </div>

      {images && node.imageCount > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {images
            .map((url, index) => ({ id: `${node.id}_${index}`, index, url }))
            .map(({ id, index: i, url }) => (
              <button
                aria-label={`Branch from image ${i + 1}`}
                aria-pressed={i === imageIndex}
                className={cn(
                  "h-9 w-16 overflow-hidden rounded-md bg-muted outline-none ring-offset-1 ring-offset-background focus-visible:ring-2 focus-visible:ring-ring",
                  i === imageIndex && "ring-2 ring-primary"
                )}
                disabled={url === null}
                key={id}
                onClick={() => onPick(i)}
                type="button"
              >
                {url ? (
                  // biome-ignore lint/performance/noImgElement: a local generated image, in a Vite app with no image optimiser.
                  <img
                    alt=""
                    className="size-full object-cover"
                    draggable={false}
                    height={36}
                    src={url}
                    width={64}
                  />
                ) : (
                  <ImageOff className="m-auto size-3.5 text-muted-foreground" />
                )}
              </button>
            ))}
        </div>
      )}

      {prompt && (
        <p className="line-clamp-3 break-words text-muted-foreground text-xs leading-relaxed">
          {prompt}
        </p>
      )}

      <div className="flex flex-wrap gap-1.5">
        <Button
          disabled={!image || isSaving}
          onClick={async () => {
            if (!image) {
              return;
            }
            playClick();
            setIsSaving(true);
            try {
              await onSaveToGallery(image);
            } finally {
              setIsSaving(false);
            }
          }}
          size="sm"
          variant="secondary"
        >
          <ImagePlus className="mr-1.5 size-3.5" />
          {isSaving ? "Saving..." : "Save to gallery"}
        </Button>
        <Button
          onClick={() => {
            playClick();
            onNewTree();
          }}
          size="sm"
          variant="ghost"
        >
          <Sprout className="mr-1.5 size-3.5" />
          Start a new tree
        </Button>
      </div>

      {image && (
        <ImageLightbox
          images={[{ id: `${node.id}-${imageIndex}`, url: image }]}
          onClose={() => {
            playDialogClose();
            setLightboxOpen(false);
          }}
          open={lightboxOpen}
        />
      )}
    </section>
  );
}

interface SourceImageProps {
  image: string | null;
  loading: boolean;
  onOpen: () => void;
}

function SourceImage({ image, loading, onOpen }: SourceImageProps) {
  if (loading) {
    return (
      <SkeletonBox
        className="aspect-video"
        height="auto"
        radius={0}
        width="100%"
      />
    );
  }
  if (!image) {
    return (
      <p className="flex aspect-video flex-col items-center justify-center gap-1.5 text-muted-foreground text-xs">
        <ImageOff className="size-5" />
        This image's file is missing
      </p>
    );
  }
  return (
    <button
      aria-label="View larger"
      className="group block w-full"
      onClick={onOpen}
      type="button"
    >
      {/* biome-ignore lint/performance/noImgElement: a local generated image, in a Vite app with no image optimiser. */}
      <img
        alt="Branch source"
        className="aspect-video w-full object-contain"
        draggable={false}
        height={720}
        src={image}
        width={1280}
      />
      <Maximize2 className="absolute top-2 right-2 size-6 rounded-md bg-black/50 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
    </button>
  );
}
