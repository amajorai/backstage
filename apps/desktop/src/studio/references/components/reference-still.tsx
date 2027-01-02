// A still of a reference video. The file can be gone (the video was removed,
// or a style came from another computer): then an icon stands in.

import { ImageOff } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { frameUrl } from "@/studio/references/reference-actions";

interface ReferenceStillProps {
  referenceId: string;
  /** File name of the still; without one the icon shows. */
  name: string | undefined;
  /** Address of a picture to show when there is no still. */
  picture?: string;
  /** What it shows; empty when the text next to it says the same. */
  alt: string;
  width: number;
  height: number;
  className?: string;
}

export const ReferenceStill = ({
  referenceId,
  name,
  picture,
  alt,
  width,
  height,
  className,
}: ReferenceStillProps) => {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    setSrc(name ? null : (picture ?? null));
    if (name) {
      frameUrl(referenceId, name)
        .then((url) => {
          if (current) {
            setSrc(url);
          }
        })
        // Not a still name: the icon stays.
        .catch(() => undefined);
    }
    return () => {
      current = false;
    };
  }, [referenceId, name, picture]);

  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground ring-1 ring-foreground/10",
        className
      )}
      style={{ width, height }}
    >
      {src ? (
        // biome-ignore lint/performance/noImgElement: the desktop app is Vite and Tauri, it has no next/image
        // biome-ignore lint/a11y/noNoninteractiveElementInteractions: onError is a load event, not something the user does
        <img
          alt={alt}
          className="size-full object-cover"
          decoding="async"
          draggable={false}
          height={height}
          loading="lazy"
          onError={() => setSrc(null)}
          src={src}
          width={width}
        />
      ) : (
        <ImageOff aria-hidden="true" className="size-4 opacity-60" />
      )}
    </span>
  );
};
