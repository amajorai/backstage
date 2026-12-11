import { TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SkeletonBox } from "@/components/shared/loading-skeleton";
import { AI_TEXT_CLASS } from "@/studio/ai/ai-text-class";
import { projectCaptionCues } from "@/studio/ai/captions";
import "@/studio/lib/caption-font-faces";
import { loadCaptionFont } from "@/studio/lib/caption-fonts";
import { VideoPlayer } from "@/studio/lib/player";
import { mediaUrl } from "@/studio/lib/project-storage";
import { loadTitleFonts } from "@/studio/lib/title-fonts";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";

/** Playhead changes smaller than this come from the player itself (ms). */
const SELF_SEEK_TOLERANCE_MS = 0.5;

/**
 * The preview. Owns one `VideoPlayer` for the lifetime of the store and keeps
 * it in step with the store: edit changes repaint, the playhead seeks,
 * `playing` plays and pauses. The player reports time back while playing.
 */
export const PreviewCanvas = () => {
  const store = useVideoEditorStore();
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playerRef = useRef<VideoPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const projectDir = useVideoEditor((state) => state.projectDir);
  const backgroundPath = useVideoEditor((state) =>
    state.edit.frame.background.type === "image"
      ? state.edit.frame.background.path
      : null
  );
  const captionFont = useVideoEditor((state) => state.edit.captions.font);
  const captionWeight = useVideoEditor((state) => state.edit.captions.weight);
  const tracks = useVideoEditor((state) => state.edit.tracks);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!(host && canvas)) {
      return;
    }
    const initial = store.getState();
    const { sources } = initial.project;
    const player = new VideoPlayer(
      canvas,
      host,
      {
        display: sources.display,
        displayUrl: initial.media.display,
        camera: sources.camera,
        cameraUrl: initial.media.camera,
        microphone: sources.microphone,
        microphoneUrl: initial.media.microphone,
        systemAudio: sources.systemAudio,
        systemAudioUrl: initial.media.systemAudio,
        capture: sources.capture,
      },
      initial.edit,
      initial.sampler,
      {
        onTime: (outputMs) => store.getState().setPlayhead(outputMs),
        onEnded: () => store.getState().setPlaying(false),
        onError: (message) => {
          setError(message);
          store.getState().setPlaying(false);
        },
        onReady: () => setReady(true),
      }
    );
    playerRef.current = player;
    player.setCaptions(projectCaptionCues(initial.project, initial.edit));
    player.seek(initial.playheadMs);

    const unsubscribe = store.subscribe((state, previous) => {
      if (state.edit !== previous.edit) {
        player.setEdit(state.edit);
      }
      if (
        state.project.transcripts !== previous.project.transcripts ||
        state.edit.clips !== previous.edit.clips ||
        state.edit.captions !== previous.edit.captions
      ) {
        player.setCaptions(projectCaptionCues(state.project, state.edit));
      }
      if (
        state.playheadMs !== previous.playheadMs &&
        Math.abs(state.playheadMs - player.currentTime) > SELF_SEEK_TOLERANCE_MS
      ) {
        player.seek(state.playheadMs);
      }
      if (state.playing !== previous.playing) {
        if (state.playing) {
          player.play();
        } else {
          player.pause();
        }
      }
    });

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        player.resize(entry.contentRect.width, entry.contentRect.height);
      }
    });
    observer.observe(host);

    return () => {
      unsubscribe();
      observer.disconnect();
      player.destroy();
      playerRef.current = null;
    };
  }, [store]);

  // A caption face loads on first use: paint again once it can be drawn.
  useEffect(() => {
    let cancelled = false;
    loadCaptionFont({ font: captionFont, weight: captionWeight }).then(() => {
      if (!cancelled) {
        playerRef.current?.redraw();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [captionFont, captionWeight]);

  // Title faces load on first use too (resolves at once when all are in).
  useEffect(() => {
    let cancelled = false;
    loadTitleFonts({ tracks }).then(() => {
      if (!cancelled) {
        playerRef.current?.redraw();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [tracks]);

  useEffect(() => {
    if (!backgroundPath) {
      playerRef.current?.setBackgroundImage(null);
      return;
    }
    let cancelled = false;
    mediaUrl(projectDir, backgroundPath)
      .then((url) => {
        if (!cancelled) {
          playerRef.current?.setBackgroundImage(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          playerRef.current?.setBackgroundImage(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [projectDir, backgroundPath]);

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden p-6">
      <div
        className="relative flex h-full w-full items-center justify-center"
        ref={hostRef}
      >
        {/* A click on the picture plays and pauses. Mouse only (tabIndex -1):
            Space does the same from the keyboard. */}
        <button
          aria-label="Play or pause the preview"
          className="relative block cursor-pointer rounded-sm shadow-lg"
          onClick={() => store.getState().togglePlaying()}
          tabIndex={-1}
          type="button"
        >
          <canvas
            aria-label="Video preview"
            className={`block rounded-sm ${AI_TEXT_CLASS}`}
            ref={canvasRef}
            role="img"
          />
          {/* The canvas is sized before the first frame: a block over it
              until the player is ready. */}
          {!(ready || error) && (
            <SkeletonBox
              className="pointer-events-none absolute inset-0"
              height="100%"
              radius="var(--radius-sm)"
              width="100%"
            />
          )}
        </button>
      </div>
      {error && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/80 p-6 text-center"
          role="alert"
        >
          <TriangleAlert className="size-6 text-destructive" />
          <p className="font-medium text-sm">The video cannot be shown</p>
          <p className="max-w-sm text-muted-foreground text-xs">{error}</p>
        </div>
      )}
    </div>
  );
};
