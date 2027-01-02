// Videos dropped on the page or on one collection, with the state for the
// highlight while files are held over it.

import { toast } from "@yusufceng1z/ding-react";
import { type DragEvent, useRef, useState } from "react";
import { error as playError } from "@/lib/sounds";
import {
  splitDroppedFiles,
  unsupportedDropMessage,
} from "@/studio/lib/import-video";

const hasFiles = (event: DragEvent): boolean =>
  event.dataTransfer.types.includes("Files");

/**
 * `handlers` go on the element that takes the files. An element inside
 * another one that also takes files wins, so a drop is handled once.
 */
export const useVideoDrop = (
  onVideos: (files: File[]) => void,
  disabled: boolean
) => {
  const [over, setOver] = useState(false);
  // Enter and leave also fire for every element inside.
  const depth = useRef(0);

  const end = () => {
    depth.current = 0;
    setOver(false);
  };

  return {
    over: over && !disabled,
    handlers: {
      onDragEnter: (event: DragEvent) => {
        if (hasFiles(event)) {
          event.stopPropagation();
          depth.current += 1;
          setOver(true);
        }
      },
      onDragLeave: (event: DragEvent) => {
        if (hasFiles(event)) {
          event.stopPropagation();
          depth.current -= 1;
          if (depth.current <= 0) {
            end();
          }
        }
      },
      onDragOver: (event: DragEvent) => {
        if (hasFiles(event)) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
      onDrop: (event: DragEvent) => {
        if (!hasFiles(event)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        end();
        if (disabled) {
          return;
        }
        const { videos, images, unsupported } = splitDroppedFiles(
          Array.from(event.dataTransfer.files)
        );
        const notAdded = unsupportedDropMessage(
          [...images, ...unsupported].map((file) => file.name)
        );
        if (notAdded) {
          playError();
          toast.warning("Only videos can be dropped here", {
            description: notAdded,
          });
        }
        if (videos.length > 0) {
          onVideos(videos);
        }
      },
    },
  };
};
