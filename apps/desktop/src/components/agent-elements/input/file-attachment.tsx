import {
  IconFileCode as FileCode,
  IconFileTypeJs as FileJson,
  IconFileText as FileText,
  IconPhoto as ImageIcon,
  IconX as X,
} from "@tabler/icons-react";
import type { ReactNode } from "react";
import {
  LightboxTrigger,
  MediaLightbox,
} from "@/components/shared/media-lightbox";
import { cn } from "../utils/cn";

export interface FileAttachmentProps {
  id: string;
  filename: string;
  size?: number;
  isImage?: boolean;
  url?: string;
  onRemove?: () => void;
  className?: string;
  display?: "chip" | "image-only";
  /**
   * When true (default) clicking the image thumbnail opens a fullscreen
   * preview. Set to false to render a non-interactive thumbnail.
   */
  enableImagePreview?: boolean;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type FileIconName = "image" | "code" | "data" | "text";

function getFileIconName(filename: string, isImage?: boolean): FileIconName {
  if (isImage) {
    return "image";
  }

  const ext = filename.split(".").pop()?.toLowerCase();

  if (
    [
      "js",
      "ts",
      "jsx",
      "tsx",
      "py",
      "rb",
      "go",
      "rs",
      "java",
      "kt",
      "swift",
      "c",
      "cpp",
      "h",
      "hpp",
      "cs",
      "php",
    ].includes(ext || "")
  ) {
    return "code";
  }

  if (["json", "yaml", "yml", "xml"].includes(ext || "")) {
    return "data";
  }

  return "text";
}

function renderFileIcon(iconName: FileIconName) {
  switch (iconName) {
    case "image":
      return <ImageIcon className="size-4 text-muted-foreground" />;
    case "code":
      return <FileCode className="size-4 text-muted-foreground" />;
    case "data":
      return <FileJson className="size-4 text-muted-foreground" />;
    default:
      return <FileText className="size-4 text-muted-foreground" />;
  }
}

/**
 * An attached image's thumbnail. When it can be previewed it is a button that
 * opens the full-screen viewer (the MediaLightbox around it).
 */
function AttachmentThumbnail({
  canPreview,
  className,
  filename,
  id,
  imageClassName,
  url,
}: {
  canPreview: boolean;
  className: string;
  filename: string;
  id: string;
  imageClassName: string;
  url: string;
}) {
  const image = (ref?: (node: HTMLImageElement | null) => void): ReactNode => (
    // biome-ignore lint/performance/noImgElement: an attached local or data: image, in a Vite app with no image optimiser.
    <img
      alt={filename}
      className={imageClassName}
      height={32}
      ref={ref}
      src={url}
      width={32}
    />
  );
  if (!canPreview) {
    return <div className={className}>{image()}</div>;
  }
  return (
    <LightboxTrigger
      aria-label={`View ${filename} full screen`}
      className={cn(
        className,
        "block cursor-zoom-in p-0 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      )}
      itemId={id}
      // The attachment may sit inside a clickable row; the click is the viewer's.
      onClick={(event) => event.stopPropagation()}
    >
      {({ imageRef }) => image(imageRef)}
    </LightboxTrigger>
  );
}

export function FileAttachment({
  id,
  filename,
  size,
  isImage,
  url,
  onRemove,
  className,
  display = "chip",
  enableImagePreview = true,
}: FileAttachmentProps) {
  const iconName = getFileIconName(filename, isImage);
  const isImageOnly = display === "image-only" && isImage && !!url;
  const canPreview = Boolean(enableImagePreview && isImage && url);

  const attachment = (
    <div
      className={cn(
        "group/attachment relative rounded-[calc(var(--an-input-border-radius)-var(--an-context-padding))] bg-muted/50",
        isImageOnly
          ? "flex size-10 items-center justify-center"
          : "flex min-w-[120px] max-w-[200px] items-center gap-2 py-1 pr-2 pl-1",
        className
      )}
    >
      {isImageOnly && url ? (
        <AttachmentThumbnail
          canPreview={canPreview}
          className="size-8 shrink-0 overflow-hidden rounded-[calc(var(--an-input-border-radius)-var(--an-context-padding)-2px)]"
          filename={filename}
          id={id}
          imageClassName="h-full w-full object-cover"
          url={url}
        />
      ) : (
        <>
          {isImage && url ? (
            <AttachmentThumbnail
              canPreview={canPreview}
              className="w-8 shrink-0 self-stretch overflow-hidden rounded-[calc(var(--an-input-border-radius)-var(--an-context-padding)-2px)]"
              filename={filename}
              id={id}
              imageClassName="aspect-square h-full w-full object-cover"
              url={url}
            />
          ) : (
            <div className="flex w-8 shrink-0 items-center justify-center self-stretch rounded-[calc(var(--an-input-border-radius)-var(--an-context-padding)-2px)] bg-muted">
              {renderFileIcon(iconName)}
            </div>
          )}

          <div className="flex min-w-0 flex-col">
            <span
              className="truncate font-medium text-foreground text-sm"
              title={filename}
            >
              {filename}
            </span>
            {size !== undefined && (
              <span className="text-[10px] text-muted-foreground">
                {formatFileSize(size)}
              </span>
            )}
          </div>
        </>
      )}

      {onRemove && (
        <button
          aria-label={`Remove ${filename}`}
          className="absolute -top-1.5 -right-1.5 z-10 flex size-4 items-center justify-center rounded-full border border-border bg-background text-muted-foreground opacity-0 transition-[opacity,transform] duration-150 ease-out hover:text-foreground focus-visible:opacity-100 active:scale-[0.97] group-hover/attachment:opacity-100"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          type="button"
        >
          <X className="size-3" />
        </button>
      )}
    </div>
  );

  if (!(canPreview && url)) {
    return attachment;
  }
  return (
    <MediaLightbox
      items={[{ id, src: url, alt: filename }]}
      label="Attached image"
    >
      {attachment}
    </MediaLightbox>
  );
}
