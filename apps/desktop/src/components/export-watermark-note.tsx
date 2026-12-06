import { Button } from "@repo/ui/button";
import { cn } from "@/lib/utils";
import { WATERMARK_TEXT } from "@/lib/watermark";

interface ExportWatermarkNoteProps {
  /** Closes the export and opens license activation, then comes back. */
  onRemove?: () => void;
  className?: string;
}

/**
 * Tells a free user that the export carries the badge, with the way to
 * remove it. Shown in the image and the video export dialogs.
 */
export function ExportWatermarkNote({
  onRemove,
  className,
}: ExportWatermarkNoteProps) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 rounded-2xl bg-[var(--bs-option)] px-4 py-3",
        className
      )}
      data-slot="export-watermark-note"
    >
      <p className="text-muted-foreground text-xs">
        Free exports have a small "{WATERMARK_TEXT}" badge in the corner.
        Everything else is unlimited.
      </p>
      {onRemove ? (
        <Button
          className="shrink-0"
          onClick={onRemove}
          size="sm"
          variant="secondary"
        >
          Remove watermark
        </Button>
      ) : null}
    </div>
  );
}
