import type { AttachedFile, AttachedImage } from "../types";
import { cn } from "../utils/cn";
import { FileAttachment } from "./file-attachment";

export type AttachmentListProps = {
  images: AttachedImage[];
  files: AttachedFile[];
  enableImagePreview: boolean;
  onRemoveImage?: (id: string) => void;
  onRemoveFile?: (id: string) => void;
};

/** Staged attachments above the textarea; the row expands when the first one is added. */
export function AttachmentList({
  images,
  files,
  enableImagePreview,
  onRemoveImage,
  onRemoveFile,
}: AttachmentListProps) {
  const show = images.length > 0 || files.length > 0;
  const removeHandler = (
    onRemove: ((id: string) => void) | undefined,
    id: string
  ) => (onRemove ? () => onRemove(id) : undefined);

  return (
    <div
      className={cn(
        "grid grid-rows-[0fr] transition-[grid-template-rows] duration-200 ease-out",
        show && "grid-rows-[1fr]"
      )}
    >
      <div className="overflow-hidden">
        {show && (
          <div className="flex flex-wrap items-center gap-[6px] px-an-context-padding pt-an-context-padding pb-0.5">
            {images.map((img) => (
              <FileAttachment
                display="image-only"
                enableImagePreview={enableImagePreview}
                filename={img.filename}
                id={img.id}
                isImage
                key={img.id}
                onRemove={removeHandler(onRemoveImage, img.id)}
                size={img.size}
                url={img.url}
              />
            ))}
            {files.map((file) => (
              <FileAttachment
                filename={file.filename}
                id={file.id}
                key={file.id}
                onRemove={removeHandler(onRemoveFile, file.id)}
                size={file.size}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
