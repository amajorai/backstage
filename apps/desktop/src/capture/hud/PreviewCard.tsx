import { convertFileSrc } from "@tauri-apps/api/core";
import { Check, Copy, FolderOpen, PencilLine, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fileNameOf, PREVIEW_DISMISS_MS } from "@/capture/hud/hud-model";
import { HUD_ENTER, IconButton, TextButton } from "@/capture/hud/hud-ui";
import { sizeLabel } from "@/capture/overlay/geometry";
import { sendHudCommand } from "@/capture/protocol";
import { messageOf } from "@/lib/error-message";
import { cn } from "@/lib/utils";
import {
  type ScreenshotResult,
  screenshotCopy,
  screenshotDelete,
  screenshotReveal,
} from "@/studio/lib/capture-native";

interface PreviewCardProps {
  result: ScreenshotResult;
  onDismiss: () => void;
}

/** How long "Copied" stays on the Copy button. */
const COPIED_FLASH_MS = 1500;

/**
 * The screenshot that was just taken: thumbnail, size, Copy, Edit in
 * Backstage, Show in folder, Delete. Goes away after 8 s unless the pointer
 * is on it.
 */
export const PreviewCard = ({ result, onDismiss }: PreviewCardProps) => {
  const [hovered, setHovered] = useState(false);
  const [copied, setCopied] = useState(result.copied);
  const [error, setError] = useState<string | null>(result.copyError);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (hovered) {
      return;
    }
    const timer = setTimeout(() => dismissRef.current(), PREVIEW_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [hovered]);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), COPIED_FLASH_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const run = (action: () => Promise<void>, failure: string): void => {
    setError(null);
    action().catch((reason: unknown) => {
      setError(`${failure} ${messageOf(reason)}`);
    });
  };

  return (
    <section
      aria-label="Screenshot saved"
      className={cn(
        "w-[25rem] select-none rounded-2xl bg-popover p-2.5 text-popover-foreground shadow-[0_10px_24px_-10px_rgb(0_0_0/0.7)] ring-1 ring-foreground/10",
        HUD_ENTER
      )}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <div className="flex gap-3">
        {/* biome-ignore lint/performance/noImgElement: a local screenshot file, in a Vite app with no image optimiser. */}
        <img
          alt=""
          className="h-[4.5rem] w-28 shrink-0 rounded-lg bg-black/40 object-contain ring-1 ring-foreground/10"
          draggable={false}
          height={result.height}
          src={convertFileSrc(result.path)}
          width={result.width}
        />
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
          <p className="font-semibold text-[14px] leading-tight">
            Screenshot saved
          </p>
          <p className="truncate text-[12px] text-muted-foreground">
            {sizeLabel(result)}
            {result.copied ? ", copied to the clipboard" : ""}
          </p>
          <p
            className="truncate text-[11px] text-muted-foreground/80"
            title={result.path}
          >
            {fileNameOf(result.path)}
          </p>
        </div>
        <IconButton
          aria-keyshortcuts="Escape"
          className="-mt-1 -mr-1 size-8"
          label="Close"
          onClick={onDismiss}
          tone="muted"
        >
          <X />
        </IconButton>
      </div>
      {error ? (
        <p
          className="mt-2 px-1 text-[12px] text-red-400 leading-snug"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      <div className="mt-2.5 flex items-center gap-1.5">
        <TextButton
          onClick={() =>
            run(async () => {
              await screenshotCopy(result.path);
              setCopied(true);
            }, "The screenshot could not be copied.")
          }
        >
          {copied ? <Check /> : <Copy />}
          {copied ? "Copied" : "Copy"}
        </TextButton>
        <TextButton
          onClick={() =>
            run(async () => {
              await sendHudCommand({
                type: "editScreenshot",
                path: result.path,
              });
              onDismiss();
            }, "The screenshot could not be opened.")
          }
          tone="primary"
        >
          <PencilLine />
          Edit in Backstage
        </TextButton>
        <IconButton
          label="Show in folder"
          onClick={() =>
            run(
              () => screenshotReveal(result.path),
              "The folder could not be opened."
            )
          }
          tone="muted"
        >
          <FolderOpen />
        </IconButton>
        <IconButton
          className="ml-auto"
          label="Delete"
          onClick={() =>
            run(async () => {
              await screenshotDelete(result.path);
              onDismiss();
            }, "The screenshot could not be deleted.")
          }
          tone="danger"
        >
          <Trash2 />
        </IconButton>
      </div>
    </section>
  );
};
