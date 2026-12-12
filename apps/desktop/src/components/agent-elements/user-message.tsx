import type { UIMessage } from "ai";
import { memo, type ReactNode } from "react";
import {
  LightboxTrigger,
  MediaLightbox,
} from "@/components/shared/media-lightbox";
import { FileAttachment } from "./input/file-attachment";
import { cn } from "./utils/cn";
import { getTextFromParts, isRecord } from "./utils/message-parts";

export interface UserMessageProps {
  message: UIMessage;
  className?: string;
  /**
   * When true (default) clicking an attached image opens a fullscreen
   * lightbox preview. Set to false to render images as plain thumbnails.
   */
  enableImagePreview?: boolean;
}

function getImageUrlFromPart(part: unknown): string | null {
  if (!isRecord(part)) {
    return null;
  }
  const type = part.type;
  if (typeof type !== "string") {
    return null;
  }

  if (type === "image") {
    const imagePart = part as { url?: string; image?: string };
    return imagePart.url ?? imagePart.image ?? null;
  }

  if (type === "data-image") {
    const dataPart = part as { data?: { url?: string } };
    return dataPart.data?.url ?? null;
  }

  if (type === "file") {
    const filePart = part as { mimeType?: string; url?: string; data?: string };
    if (filePart.mimeType?.startsWith("image/")) {
      if (filePart.url) {
        return filePart.url;
      }
      if (filePart.data) {
        return `data:${filePart.mimeType};base64,${filePart.data}`;
      }
    }
  }

  return null;
}

/** The fields read from a part whose type is "file". */
interface FilePart {
  filename?: string;
  name?: string;
  fileName?: string;
  size?: number;
  mimeType?: string;
  url?: string;
}

function getFileFromPart(part: unknown) {
  if (!isRecord(part)) {
    return null;
  }
  if (part.type !== "file") {
    return null;
  }
  const filePart = part as FilePart;
  const filename =
    filePart.filename || filePart.name || filePart.fileName || "Attachment";
  const isImage = filePart.mimeType?.startsWith("image/") ?? false;
  if (isImage) {
    return null;
  }
  return {
    filename,
    size: filePart.size,
  };
}

/** The images and the other files a user message carries. */
function collectAttachments(message: UIMessage) {
  const images: string[] = [];
  const files: Array<{ filename: string; size?: number }> = [];
  for (const part of message.parts ?? []) {
    const imageUrl = getImageUrlFromPart(part);
    if (imageUrl) {
      images.push(imageUrl);
    }
    const file = getFileFromPart(part);
    if (file) {
      files.push(file);
    }
  }
  if (isRecord(message) && Array.isArray(message.experimental_attachments)) {
    for (const att of message.experimental_attachments as Array<{
      contentType?: string;
      url?: string;
    }>) {
      if (att.contentType?.startsWith("image/") && att.url) {
        images.push(att.url);
      }
    }
  }
  return { images, files };
}

interface AttachedImage {
  id: string;
  src: string;
  alt: string;
}

const thumbnailFrame =
  "max-w-[200px] rounded-an-message bg-an-foreground/4 p-1.5";

/** An attached image, as a button that opens the viewer when it may. */
function AttachedImageThumbnail({
  image,
  preview,
}: {
  image: AttachedImage;
  preview: boolean;
}) {
  const picture = (ref?: (node: HTMLImageElement | null) => void) => (
    // biome-ignore lint/performance/noImgElement: an attached local or data: image, in a Vite app with no image optimiser.
    <img
      alt={image.alt}
      className="block h-auto max-h-[120px] w-auto max-w-[184px] rounded-an-message-inner object-cover"
      height={120}
      ref={ref}
      src={image.src}
      width={184}
    />
  );
  if (!preview) {
    return <div className={thumbnailFrame}>{picture()}</div>;
  }
  return (
    <LightboxTrigger
      aria-label={`View ${image.alt.toLowerCase()} full screen`}
      className={cn(
        thumbnailFrame,
        "block cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-ring"
      )}
      itemId={image.id}
    >
      {({ imageRef }) => picture(imageRef)}
    </LightboxTrigger>
  );
}

export const UserMessage = memo(function UserMessage({
  message,
  className,
  enableImagePreview = true,
}: UserMessageProps) {
  const text = getTextFromParts(message.parts ?? [], "");
  const { images, files } = collectAttachments(message);

  if (!text && images.length === 0 && files.length === 0) {
    return null;
  }

  const attachedImages: AttachedImage[] = images.map((url, i) => ({
    id: `${message.id}-img-${i}`,
    src: url,
    alt: `Attached image ${i + 1} of ${images.length}`,
  }));
  const preview = enableImagePreview && attachedImages.length > 0;
  const thumbnails: ReactNode = attachedImages.map((image) => (
    <AttachedImageThumbnail image={image} key={image.id} preview={preview} />
  ));

  return (
    <div className={cn("flex flex-col items-end gap-1", className)}>
      {preview ? (
        <MediaLightbox items={attachedImages} label="Attached images">
          {thumbnails}
        </MediaLightbox>
      ) : (
        thumbnails
      )}
      {files.length > 0 && (
        <div className="flex flex-col items-end gap-2">
          {files.map((file, i) => (
            <FileAttachment
              filename={file.filename}
              id={`${file.filename}-${i}`}
              key={`${file.filename}-${i}`}
              size={file.size}
            />
          ))}
        </div>
      )}
      {text && (
        <div className="ms-[70px] max-w-[calc(95%-40px)]">
          <div className="rounded-an-message bg-an-user-message-bg px-3.5 py-1.5 text-an-user-message-text text-sm transition-colors">
            <p className="wrap-break-word whitespace-pre-wrap leading-5">
              {text}
            </p>
          </div>
        </div>
      )}
    </div>
  );
});
