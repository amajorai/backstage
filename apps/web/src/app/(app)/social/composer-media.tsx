"use client";

import { formatBytes, formatSeconds } from "@backstage/social/check";
import { MEDIA_MAX_BYTES } from "@backstage/social/networks";
import { Upload } from "lucide-react";
import { type DragEvent, useEffect, useId, useRef, useState } from "react";
import {
  errorWords,
  isMediaGone,
  mediaUrl,
  uploadMedia,
} from "@/lib/social/api";
import type { Draft } from "@/lib/social/draft";
import type { SocialMedia } from "@/lib/social/types";
import {
  click as playClick,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";

const TYPES = ["image/jpeg", "image/png", "video/mp4"];

function mediaWords({ bytes, height, seconds, width }: SocialMedia): string {
  return [
    formatBytes(bytes),
    ...(width && height ? [`${width} x ${height}`] : []),
    ...(seconds ? [formatSeconds(seconds)] : []),
  ].join(", ");
}

/** The file of the post, big enough to check it is the right one. */
function Preview({
  media,
  onGone,
}: {
  media: SocialMedia;
  /** The server does not have the file any more. */
  onGone: () => void;
}) {
  const [hidden, setHidden] = useState(false);
  const here = useRef(false);

  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  /** The browser shows nothing: the file is gone, or only its preview is. */
  async function look() {
    const gone = await isMediaGone(media.id);
    if (!here.current) {
      return;
    }
    if (gone) {
      onGone();
    } else {
      setHidden(true);
    }
  }

  if (hidden) {
    return (
      <p aria-live="polite" className="so-quiet">
        This browser cannot show the file. It is uploaded and stays in your
        post.
      </p>
    );
  }
  return media.kind === "image" ? (
    // biome-ignore lint/performance/noImgElement: a private file of this account
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: only listens for a file that is gone
    <img
      alt={media.name}
      className="so-preview"
      height={media.height ?? undefined}
      onError={look}
      src={mediaUrl(media.id)}
      width={media.width ?? undefined}
    />
  ) : (
    // biome-ignore lint/a11y/useMediaCaption: the person's own file, before it is posted
    <video
      aria-label={media.name}
      className="so-preview"
      controls
      onError={look}
      playsInline
      preload="metadata"
      src={mediaUrl(media.id)}
    />
  );
}

/** A picture or a video for the post, uploaded in parts as it is chosen. */
export function MediaField({
  alt,
  media,
  onChange,
  onUploading,
}: {
  alt: string;
  media: SocialMedia | null;
  onChange: (part: Partial<Draft>) => void;
  onUploading: (uploading: boolean) => void;
}) {
  const altId = useId();
  const [progress, setProgress] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  const [over, setOver] = useState(false);
  const running = useRef<AbortController | null>(null);

  // Leaving the page ends the upload. The server drops what it got.
  useEffect(() => () => running.current?.abort(), []);

  function stop() {
    running.current?.abort();
    running.current = null;
    setProgress(null);
    onUploading(false);
  }

  function refuse(words: string) {
    playError();
    setProblem(words);
  }

  async function take(file: File | undefined) {
    if (!file) {
      return;
    }
    if (!TYPES.includes(file.type)) {
      refuse("Use a JPEG or PNG picture, or an MP4 video.");
      return;
    }
    if (file.size > MEDIA_MAX_BYTES) {
      refuse(
        `Use a file of ${formatBytes(MEDIA_MAX_BYTES)} or less. This one is ${formatBytes(file.size)}.`
      );
      return;
    }
    playClick();
    const control = new AbortController();
    running.current = control;
    setProblem("");
    setName(file.name);
    setProgress(0);
    onUploading(true);
    try {
      const uploaded = await uploadMedia(file, control.signal, setProgress);
      if (!control.signal.aborted) {
        onChange({ alt: "", media: uploaded });
        playSuccess();
        stop();
      }
    } catch (error) {
      if (!control.signal.aborted) {
        stop();
        refuse(errorWords(error));
      }
    }
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    take(event.dataTransfer.files[0]);
  }

  const percent = Math.round((progress ?? 0) * 100);
  return (
    <section className="ac-card so-field">
      <h2 className="bh-display bh-h3">Picture or video</h2>
      {progress === null && !media ? (
        // biome-ignore lint/a11y/noNoninteractiveElementInteractions: dropping is an extra, the file field inside does the same
        <label
          className="so-drop"
          data-over={over ? "" : undefined}
          onDragLeave={() => setOver(false)}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDrop={drop}
        >
          <Upload aria-hidden="true" size={22} />
          <strong>Choose a file</strong>
          <span>
            A video Backstage exported, or a picture. MP4, JPEG or PNG, up to{" "}
            {formatBytes(MEDIA_MAX_BYTES)}.
          </span>
          <input
            accept={TYPES.join(",")}
            className="sr-only"
            onChange={(event) => {
              take(event.target.files?.[0]);
              // So the same file can be chosen again after an error.
              event.target.value = "";
            }}
            type="file"
          />
        </label>
      ) : null}
      {progress === null ? null : (
        <div className="so-upload">
          <p>
            <strong>{name}</strong>
            <span>{percent}%</span>
          </p>
          <progress
            aria-label={`Uploading ${name}`}
            max={100}
            value={percent}
          />
          <p className="so-quiet">
            Keep this page open until the file is uploaded.
          </p>
          <button
            className="bh-btn"
            data-size="sm"
            onClick={() => {
              playClick();
              stop();
            }}
            type="button"
          >
            Stop
          </button>
        </div>
      )}
      {media && progress === null ? (
        <>
          <Preview
            key={media.id}
            media={media}
            onGone={() => {
              onChange({ media: null });
              setProblem("This file is no longer here. Choose it again.");
            }}
          />
          <div className="so-target">
            <strong>{media.name}</strong>
            <span className="so-length">{mediaWords(media)}</span>
            <button
              className="so-link"
              onClick={() => {
                playClick();
                onChange({ alt: "", media: null });
              }}
              type="button"
            >
              Remove
            </button>
          </div>
          <div className="ac-field">
            <label htmlFor={altId}>
              Describe it for people who cannot see it
            </label>
            <textarea
              id={altId}
              onChange={(event) => onChange({ alt: event.target.value })}
              rows={2}
              value={alt}
            />
          </div>
        </>
      ) : null}
      <p className="so-target-error" role="alert">
        {problem}
      </p>
    </section>
  );
}
