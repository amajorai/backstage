import { Button } from "@repo/ui/button";
import { convertFileSrc } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { X } from "lucide-react";
import { type ComponentProps, useCallback, useRef, useState } from "react";
import { addImages } from "@/components/gallery/add-images";
import { reportNotAdded } from "@/components/gallery/report-not-added";
import { ModalBackdrop } from "@/components/shared/ModalBackdrop";
import { VideoProblem } from "@/components/shared/video-problem";
import { withClickSound } from "@/lib/click-sound";
import { delete_, success } from "@/lib/sounds";
import { captureFrame, videoProblem } from "@/lib/video-frame";

interface VideoExtractorProps {
  onClose: () => void;
}

interface SelectedFrame {
  id: string;
  dataUrl: string;
  timestamp: number;
}

/** `m:ss` for a time in seconds. */
function formatClock(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function frameCount(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

interface VideoStageProps
  extends Pick<
    ComponentProps<"video">,
    | "onError"
    | "onLoadedData"
    | "onLoadedMetadata"
    | "onLoadStart"
    | "onTimeUpdate"
    | "ref"
    | "src"
  > {
  /** Why the video cannot be played, or null. */
  problem: string | null;
  captureFailed: boolean;
}

/** The picked video, or a message in its place when it cannot be played. */
function VideoStage({
  problem,
  captureFailed,
  onError,
  onLoadedData,
  onLoadedMetadata,
  onLoadStart,
  onTimeUpdate,
  ref,
  src,
}: VideoStageProps) {
  if (problem) {
    return (
      <VideoProblem
        className="aspect-video rounded-lg bg-muted"
        detail={problem}
        title="This video cannot be played"
      />
    );
  }
  return (
    <>
      <div className="aspect-video overflow-hidden rounded-lg bg-black">
        {/* biome-ignore lint/a11y/useMediaCaption: a local file the user picked, there are no captions to load. */}
        <video
          className="h-full w-full object-contain"
          crossOrigin="anonymous"
          onError={onError}
          onLoadedData={onLoadedData}
          onLoadedMetadata={onLoadedMetadata}
          onLoadStart={onLoadStart}
          onTimeUpdate={onTimeUpdate}
          preload="auto"
          ref={ref}
          src={src}
        />
      </div>
      {captureFailed && (
        <p className="mt-2 text-destructive text-xs" role="alert">
          This frame could not be added. Try again, or pick another moment.
        </p>
      )}
    </>
  );
}

export function VideoExtractor({ onClose }: VideoExtractorProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [selectedFrames, setSelectedFrames] = useState<SelectedFrame[]>([]);
  const [previewFrame, setPreviewFrame] = useState<SelectedFrame | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  /** Why the video cannot be played, or null. */
  const [problem, setProblem] = useState<string | null>(null);
  /** The video has loaded and has a picture. */
  const [canCapture, setCanCapture] = useState(false);
  const [captureFailed, setCaptureFailed] = useState(false);

  const handleSelectVideo = useCallback(async () => {
    const selected = await open({
      multiple: false,
      filters: [
        {
          name: "Videos",
          extensions: ["mp4", "webm", "mov", "avi", "mkv"],
        },
      ],
    });

    if (selected) {
      const assetUrl = convertFileSrc(selected as string);
      setVideoSrc(assetUrl);
      setSelectedFrames([]);
      setPreviewFrame(null);
      // Shows the video again, which also loads the same file once more
      setProblem(null);
      setCaptureFailed(false);
    }
  }, []);

  /** A new file, or the same one after a preview: it starts at 0 again. */
  const handleLoadStart = useCallback(() => {
    setCurrentTime(0);
    setCanCapture(false);
    setCaptureFailed(false);
  }, []);

  /** On the first frame, and on an error at any time. */
  const checkVideo = useCallback(
    (e: React.SyntheticEvent<HTMLVideoElement>) => {
      const found = videoProblem(e.currentTarget);
      setProblem(found);
      setCanCapture(!found);
    },
    []
  );

  const handleLoadedMetadata = useCallback(() => {
    if (videoRef.current) {
      setDuration(videoRef.current.duration);
    }
  }, []);

  const handleTimeUpdate = useCallback(() => {
    if (videoRef.current) {
      setCurrentTime(videoRef.current.currentTime);
    }
  }, []);

  const handleSeek = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const time = Number.parseFloat(e.target.value);
    if (videoRef.current) {
      videoRef.current.currentTime = time;
      setCurrentTime(time);
      setCaptureFailed(false);
    }
  }, []);

  const handleAddFrame = useCallback(() => {
    if (!(videoRef.current && canvasRef.current)) {
      return;
    }
    const dataUrl = captureFrame(videoRef.current, canvasRef.current);
    setCaptureFailed(!dataUrl);
    if (!dataUrl) {
      return;
    }
    const frame: SelectedFrame = {
      id: crypto.randomUUID(),
      dataUrl,
      timestamp: currentTime,
    };
    setSelectedFrames((prev) => [...prev, frame]);
  }, [currentTime]);

  const handleRemoveFrame = useCallback((id: string) => {
    setSelectedFrames((prev) => prev.filter((f) => f.id !== id));
    setPreviewFrame((prev) => (prev?.id === id ? null : prev));
  }, []);

  const handleImport = useCallback(async () => {
    setIsImporting(true);
    const { added, failed } = await addImages(
      selectedFrames.map((frame) => ({
        name: `Frame ${formatClock(frame.timestamp)}`,
        load: () => frame.dataUrl,
      }))
    );
    reportNotAdded(failed);
    setIsImporting(false);
    // With nothing added the picked frames stay, to try again
    if (added > 0) {
      onClose();
    }
  }, [selectedFrames, onClose]);

  const togglePreview = (frame: SelectedFrame) =>
    setPreviewFrame(previewFrame?.id === frame.id ? null : frame);

  const progress = duration ? (currentTime / duration) * 100 : 0;

  return (
    <ModalBackdrop
      className="flex w-[800px] max-w-[90vw] flex-col overflow-hidden"
      onClose={onClose}
      title="Extract Video Frames"
      tone="blur"
    >
      <div className="flex in-drawer:hidden items-center justify-between border-border border-b px-5 py-4">
        <h2 className="font-semibold text-lg">Extract Video Frames</h2>
        <Button
          onClick={withClickSound(onClose)}
          size="icon-sm"
          variant="ghost"
        >
          <X className="size-4" />
        </Button>
      </div>

      <div className="p-5 in-drawer:px-0 in-drawer:py-2">
        {videoSrc ? (
          <>
            {previewFrame ? (
              <div className="relative aspect-video overflow-hidden rounded-lg bg-black">
                {/* biome-ignore lint/performance/noImgElement: a frame captured in memory, in a Vite app with no image optimiser. */}
                {/* biome-ignore lint/correctness/useImageSize: sized by its box (h-full w-full). */}
                <img
                  alt={`Frame at ${formatClock(previewFrame.timestamp)}`}
                  className="h-full w-full object-contain"
                  src={previewFrame.dataUrl}
                />
                <button
                  className="absolute top-2 right-2 flex in-drawer:min-h-12 items-center gap-1 rounded bg-black/60 px-2 py-1 text-white text-xs hover:bg-black/80"
                  onClick={withClickSound(() => setPreviewFrame(null))}
                  type="button"
                >
                  <X className="size-3" />
                  Back to video
                </button>
              </div>
            ) : (
              <VideoStage
                captureFailed={captureFailed}
                onError={checkVideo}
                onLoadedData={checkVideo}
                onLoadedMetadata={handleLoadedMetadata}
                onLoadStart={handleLoadStart}
                onTimeUpdate={handleTimeUpdate}
                problem={problem}
                ref={videoRef}
                src={videoSrc}
              />
            )}

            {!(previewFrame || problem) && (
              <div className="mt-4">
                <input
                  aria-label="Position in the video"
                  className="h-2 w-full cursor-pointer appearance-none rounded-full [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:cursor-grab [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary"
                  max={duration || 100}
                  min={0}
                  onChange={handleSeek}
                  step={0.01}
                  style={{
                    background: `linear-gradient(to right, #38bdf8 ${progress}%, var(--muted) ${progress}%)`,
                  }}
                  type="range"
                  value={currentTime}
                />
                <div className="mt-2 flex justify-between text-muted-foreground text-sm">
                  <span>{formatClock(currentTime)}</span>
                  <span>{formatClock(duration)}</span>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="flex aspect-video items-center justify-center rounded-lg bg-muted">
            <Button onClick={withClickSound(handleSelectVideo)}>
              Select Video
            </Button>
          </div>
        )}

        <canvas className="hidden" ref={canvasRef} />
      </div>

      {selectedFrames.length > 0 && (
        <div className="border-border border-t in-drawer:px-0 px-5 py-3">
          <p className="mb-2 text-muted-foreground text-xs">
            {frameCount(selectedFrames.length, "frame")} selected
          </p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {selectedFrames.map((frame) => (
              <div className="group relative shrink-0" key={frame.id}>
                <button
                  className="block cursor-pointer"
                  onClick={() => togglePreview(frame)}
                  type="button"
                >
                  {/* biome-ignore lint/performance/noImgElement: a frame captured in memory, in a Vite app with no image optimiser. */}
                  {/* biome-ignore lint/correctness/useImageSize: sized by its class (h-16 w-24). */}
                  <img
                    alt={`Frame at ${formatClock(frame.timestamp)}`}
                    className={`h-16 w-24 rounded object-cover ring-2 transition-all ${
                      previewFrame?.id === frame.id
                        ? "ring-accent"
                        : "ring-transparent hover:ring-muted-foreground"
                    }`}
                    src={frame.dataUrl}
                  />
                </button>
                <button
                  aria-label={`Remove the frame at ${formatClock(frame.timestamp)}`}
                  className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-white opacity-0 pointer-coarse:opacity-100 transition-opacity group-hover:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    delete_();
                    handleRemoveFrame(frame.id);
                  }}
                  type="button"
                >
                  {/* A finger needs more than the 16px that show. */}
                  <span className="absolute top-0 right-0 in-drawer:size-12" />
                  <X className="size-2.5" />
                </button>
                <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-white text-xs">
                  {formatClock(frame.timestamp)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex in-drawer:flex-wrap items-center justify-between border-border border-t in-drawer:px-0 px-5 in-drawer:py-2 py-4 in-drawer:[&_button]:min-h-12">
        <div className="flex gap-2">
          {videoSrc && (
            <Button
              onClick={withClickSound(handleSelectVideo)}
              variant="outline"
            >
              Change Video
            </Button>
          )}
        </div>
        <div className="flex in-drawer:flex-wrap gap-3">
          <Button onClick={withClickSound(onClose)} variant="ghost">
            Cancel
          </Button>
          {videoSrc && !previewFrame && (
            <Button
              disabled={!canCapture}
              onClick={withClickSound(handleAddFrame)}
              variant="outline"
            >
              Add Frame
            </Button>
          )}
          <Button
            disabled={selectedFrames.length === 0 || isImporting}
            onClick={() => {
              success();
              handleImport();
            }}
          >
            {isImporting
              ? "Importing…"
              : `Import ${selectedFrames.length > 0 ? frameCount(selectedFrames.length, "Frame") : "Frames"}`}
          </Button>
        </div>
      </div>
    </ModalBackdrop>
  );
}
