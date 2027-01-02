// The real `StyleToolHost`: the video tab in front, the local speech
// detector, and the stills kept of a reference video.

import { stillUrl } from "@/studio/references/reference-files";
import type { StyleToolHost } from "./style";
import type { ToolImage } from "./types";
import { appVideoHost } from "./video-host";

const DATA_URL_HEAD = /^data:[^,]*,/;

const base64Of = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(String(reader.result).replace(DATA_URL_HEAD, ""));
    reader.onerror = () => reject(new Error("The still could not be read."));
    reader.readAsDataURL(blob);
  });

const loadStill = async (
  referenceId: string,
  frame: string
): Promise<ToolImage> => {
  const response = await fetch(await stillUrl(referenceId, frame));
  if (!response.ok) {
    throw new Error("This still is not kept any more.");
  }
  return {
    data: await base64Of(await response.blob()),
    mimeType: "image/jpeg",
  };
};

export const appStyleHost: StyleToolHost = { ...appVideoHost, loadStill };
