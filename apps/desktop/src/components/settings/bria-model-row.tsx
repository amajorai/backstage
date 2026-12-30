// One downloadable background removal model.
import { Button } from "@repo/ui/button";
import { Download } from "lucide-react";
import type { BriaModelState } from "@/hooks/use-bria-models";
import { download as playDownload } from "@/lib/sounds";

export function formatBytes(bytes: number): string {
  if (bytes === 0) {
    return "0 B";
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

interface BriaModelRowProps {
  title: string;
  downloadSizeMb: string;
  model: BriaModelState;
  onDownload: () => void;
}

export function BriaModelRow({
  title,
  downloadSizeMb,
  model,
  onDownload,
}: BriaModelRowProps) {
  const {
    status: briaStatus,
    downloading: isDownloading,
    progress: downloadProgress,
    percent: downloadPercent,
  } = model;
  let description = "Checking status…";
  if (briaStatus !== null) {
    description = briaStatus.exists
      ? `${formatBytes(briaStatus.size_bytes)} · ${briaStatus.path}`
      : `Model not found. Download it once (~${downloadSizeMb}) to use BRIA background removal.`;
  }

  return (
    <div className="flex items-center justify-between">
      <div className="flex-1 pr-4">
        <p className="font-medium text-sm">{title}</p>
        <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
          {description}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {briaStatus?.exists ? (
          <Button
            disabled={isDownloading}
            onClick={() => {
              playDownload();
              onDownload();
            }}
            size="sm"
            variant="ghost"
          >
            Re-download
          </Button>
        ) : (
          <div className="flex flex-col items-end gap-2">
            {isDownloading && downloadProgress && (
              <div className="w-40 space-y-1">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${downloadPercent ?? 0}%` }}
                  />
                </div>
                <p className="text-muted-foreground text-xs">
                  {formatBytes(downloadProgress.downloaded)} /{" "}
                  {formatBytes(downloadProgress.total)} ({downloadPercent}%)
                </p>
              </div>
            )}
            <Button
              disabled={isDownloading}
              onClick={() => {
                playDownload();
                onDownload();
              }}
              size="sm"
            >
              <Download className="mr-2 size-4" />
              {isDownloading ? "Downloading…" : "Download Model"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
