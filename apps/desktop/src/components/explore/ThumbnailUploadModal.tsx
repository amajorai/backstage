import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { toast } from "@yusufceng1z/ding-react";
import { ImageOff, Info, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { YoutubeProblemNotice } from "@/components/explore/youtube-problem-notice";
import { Skeleton, SkeletonBox } from "@/components/shared/loading-skeleton";
import { logger } from "@/lib/logger";
import { click, success } from "@/lib/sounds";
import { loadFullImage } from "@/lib/thumbnail-storage";
import { cn } from "@/lib/utils";
import { YoutubeApiError } from "@/lib/youtube-api-error";
import { SAMPLE_PROJECT_TILES } from "@/lib/youtube-channel-samples";
import { uploadThumbnail } from "@/lib/youtube-my-channel-api";
import { withAccessToken } from "@/lib/youtube-oauth";
import { recordThumbnailUpload } from "@/lib/youtube-thumbnail-history";
import { prepareThumbnail } from "@/lib/youtube-thumbnail-image";
import { useGalleryStore } from "@/stores/use-gallery-store";

interface ThumbnailUploadModalProps {
  videoId: string;
  videoTitle: string;
  open: boolean;
  onClose: () => void;
  onSettings: () => void;
}

type SelectedSource =
  | { type: "project"; projectId: string }
  | { type: "file"; file: File }
  | null;

/** How many recent projects the dialog offers. */
const PROJECT_LIMIT = 12;

/** A picture problem the dialog explains itself, not a YouTube problem. */
class PictureError extends Error {}

async function readSource(source: NonNullable<SelectedSource>): Promise<Blob> {
  if (source.type === "file") {
    return source.file;
  }
  const dataUrl = await loadFullImage(source.projectId);
  if (!dataUrl) {
    throw new PictureError("missing");
  }
  return await (await fetch(dataUrl)).blob();
}

export function ThumbnailUploadModal({
  videoId,
  videoTitle,
  open,
  onClose,
  onSettings,
}: ThumbnailUploadModalProps) {
  const galleryLoaded = useGalleryStore((s) => s.isLoaded);
  const thumbnails = useGalleryStore((s) => s.thumbnails);
  const loadFromDb = useGalleryStore((s) => s.loadFromDb);
  const loadPreviewForId = useGalleryStore((s) => s.loadPreviewForId);

  const [selected, setSelected] = useState<SelectedSource>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  /** Project id to preview URL; null once known to have no preview. */
  const [previews, setPreviews] = useState<Map<string, string | null>>(
    new Map()
  );
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const projects = thumbnails.slice(0, PROJECT_LIMIT);

  useEffect(() => {
    if (open && !galleryLoaded) {
      loadFromDb();
    }
  }, [open, galleryLoaded, loadFromDb]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the project ids, not the array
  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    for (const project of projects) {
      loadPreviewForId(project.id)
        .catch(() => null)
        .then((url) => {
          if (cancelled) {
            return;
          }
          setPreviews((current) => new Map(current).set(project.id, url));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [open, projects.map((p) => p.id).join(","), loadPreviewForId]);

  useEffect(
    () => () => {
      if (filePreviewUrl) {
        URL.revokeObjectURL(filePreviewUrl);
      }
    },
    [filePreviewUrl]
  );

  const choose = (source: SelectedSource) => {
    click();
    setSelected(source);
    setError(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) {
      return;
    }
    choose({ type: "file", file });
    setFilePreviewUrl(URL.createObjectURL(file));
  };

  const handleUpload = async () => {
    if (!selected) {
      return;
    }
    click();
    setIsUploading(true);
    setError(null);
    try {
      let prepared: Awaited<ReturnType<typeof prepareThumbnail>>;
      const source = await readSource(selected).catch((e: unknown) => {
        throw e instanceof PictureError ? e : new PictureError("unreadable");
      });
      try {
        prepared = await prepareThumbnail(source);
      } catch {
        throw new PictureError("unreadable");
      }
      await withAccessToken((token) =>
        uploadThumbnail(token, videoId, prepared.upload)
      );
      try {
        await recordThumbnailUpload({
          videoId,
          thumbnailUrl: prepared.historyPreview,
          projectId: selected.type === "project" ? selected.projectId : null,
        });
      } catch {
        logger.warn("[YtUpload] The upload history could not be saved");
      }
      success();
      toast.success("Thumbnail updated", {
        description: "YouTube can take a few minutes to show it everywhere.",
      });
      onClose();
    } catch (err) {
      if (err instanceof YoutubeApiError) {
        logger.warn(
          { problem: err.problem, reason: err.reason },
          "[YtUpload] The thumbnail did not upload"
        );
      }
      setError(err);
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Credenza
      onOpenChange={(next) => {
        if (!(next || isUploading)) {
          onClose();
        }
      }}
      open={open}
    >
      <CredenzaContent className="max-h-[85vh] overflow-y-auto overflow-x-hidden sm:max-w-lg">
        <CredenzaHeader className="min-w-0">
          <CredenzaTitle>Upload a thumbnail to YouTube</CredenzaTitle>
          <CredenzaDescription className="truncate" title={videoTitle}>
            {videoTitle}
          </CredenzaDescription>
        </CredenzaHeader>

        <div className="flex min-w-0 flex-col gap-5">
          <section className="flex flex-col gap-2">
            <p className="font-medium text-sm">From your projects</p>
            <Skeleton
              data={galleryLoaded ? projects : null}
              label="Loading your projects"
              sample={SAMPLE_PROJECT_TILES}
            >
              {(tiles) =>
                tiles.length === 0 ? (
                  <p className="text-muted-foreground text-xs">
                    No projects yet. Make a thumbnail in the editor first, or
                    pick a file below.
                  </p>
                ) : (
                  <div className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto overflow-x-hidden pr-1">
                    {tiles.map((t) => (
                      <ProjectTile
                        isSelected={
                          selected?.type === "project" &&
                          selected.projectId === t.id
                        }
                        key={t.id}
                        name={t.name}
                        onSelect={() =>
                          choose({ type: "project", projectId: t.id })
                        }
                        preview={previews.get(t.id)}
                      />
                    ))}
                  </div>
                )
              }
            </Skeleton>
          </section>

          <section className="flex min-w-0 flex-col gap-2">
            <p className="font-medium text-sm">Or a file</p>
            <div className="flex min-w-0 items-center gap-3">
              <Button
                onClick={() => {
                  click();
                  fileInputRef.current?.click();
                }}
                size="sm"
                variant="outline"
              >
                <Upload className="size-4" />
                Choose file
              </Button>
              {selected?.type === "file" && (
                <span className="min-w-0 truncate text-muted-foreground text-xs">
                  {selected.file.name}
                </span>
              )}
            </div>
            {filePreviewUrl && selected?.type === "file" && (
              <img
                alt="The chosen file"
                className="aspect-video w-40 rounded-lg bg-muted object-cover"
                src={filePreviewUrl}
              />
            )}
            <input
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleFileChange}
              ref={fileInputRef}
              type="file"
            />
          </section>

          <p className="flex items-start gap-2 text-muted-foreground text-xs">
            <Info className="mt-px size-3.5 shrink-0" />
            The new picture replaces the video&apos;s thumbnail on YouTube right
            away. Backstage fits it within 1280 by 720 and under 2 MB.
          </p>

          {error instanceof PictureError ? (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-destructive text-sm">
              {error.message === "missing"
                ? "This project has no saved picture yet. Open it in the editor and save, or pick a file."
                : "This picture could not be read. Try a JPEG, PNG or WebP file."}
            </p>
          ) : (
            error !== null && (
              <YoutubeProblemNotice
                compact
                error={error}
                onRetry={handleUpload}
                onSettings={onSettings}
              />
            )
          )}
        </div>

        <CredenzaFooter>
          <Button
            disabled={isUploading}
            onClick={() => {
              click();
              onClose();
            }}
            size="sm"
            variant="ghost"
          >
            Cancel
          </Button>
          <Button
            disabled={!selected || isUploading}
            onClick={handleUpload}
            size="sm"
          >
            <Upload className="size-4" />
            {isUploading ? "Uploading" : "Upload"}
          </Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}

function ProjectTile({
  name,
  preview,
  isSelected,
  onSelect,
}: {
  name: string;
  /** Undefined while loading, null when the project has no preview. */
  preview: string | null | undefined;
  isSelected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      aria-pressed={isSelected}
      className={cn(
        "flex min-w-0 flex-col gap-1 rounded-md border-2 p-1 transition-colors",
        isSelected ? "border-primary" : "border-transparent hover:border-border"
      )}
      onClick={onSelect}
      type="button"
    >
      <div className="aspect-video w-full overflow-hidden rounded bg-muted">
        <TilePreview preview={preview} />
      </div>
      <p className="w-full truncate text-center text-[10px] text-muted-foreground">
        {name}
      </p>
    </button>
  );
}

function TilePreview({ preview }: { preview: string | null | undefined }) {
  if (preview === undefined) {
    return <SkeletonBox height="100%" radius={0} width="100%" />;
  }
  if (preview === null) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        <ImageOff className="size-4" />
      </div>
    );
  }
  return <img alt="" className="h-full w-full object-cover" src={preview} />;
}
