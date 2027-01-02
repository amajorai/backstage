// The pixels of a thumbnail: YouTube's picture of a link, or a picture on
// this computer. It is only looked at: nothing here keeps, copies or sends
// it, and the person or thing in front is found with the model the image
// editor removes backgrounds with, on this computer.

import { invoke } from "@tauri-apps/api/core";
import { removeBackgroundAsync } from "@/lib/background-removal";
import { loadImage } from "@/lib/load-image";
import {
  BG_REMOVAL_MODEL_MAP,
  useAppSettingsStore,
} from "@/stores/use-app-settings-store";
import { findText } from "@/studio/references/text-finder";

/** What Rust opens for the editor too. */
export const PICTURE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif"];

/**
 * From large to small, without the ones that have black bars. Not every
 * video has the large ones.
 */
const LINK_PICTURES = ["maxresdefault", "hq720", "mqdefault"];

/** The size the stills of a video are measured at. */
const LONGEST_SIDE = 640;

interface ImageBytes {
  base64: string;
  mimeType: string;
}

export type PictureSource =
  | { from: "link"; videoId: string }
  | { from: "picture"; path: string };

const dataUrlOf = ({ base64, mimeType }: ImageBytes): string =>
  `data:${mimeType};base64,${base64}`;

const fetchLinkPicture = async (videoId: string): Promise<ImageBytes> => {
  let problem: unknown;
  for (const name of LINK_PICTURES) {
    try {
      return await invoke<ImageBytes>("agent_fetch_image", {
        url: `https://i.ytimg.com/vi/${videoId}/${name}.jpg`,
      });
    } catch (error) {
      problem = error;
    }
  }
  throw new Error("The picture of this video could not be loaded.", {
    cause: problem,
  });
};

const draw = (
  image: HTMLImageElement,
  width: number,
  height: number
): HTMLCanvasElement => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    throw new Error("The picture could not be drawn.");
  }
  context.drawImage(image, 0, 0, width, height);
  return canvas;
};

const pixelsOf = (canvas: HTMLCanvasElement): ImageData => {
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("The picture could not be drawn.");
  }
  return context.getImageData(0, 0, canvas.width, canvas.height);
};

/** A small copy of the picture in memory, all of them the same size. */
const loadPicture = async (
  source: PictureSource
): Promise<HTMLCanvasElement> => {
  const bytes =
    source.from === "link"
      ? await fetchLinkPicture(source.videoId)
      : await invoke<ImageBytes>("agent_read_image_file", {
          path: source.path,
        });
  const image = await loadImage(dataUrlOf(bytes)).catch(() => {
    throw new Error("This picture could not be opened.");
  });
  const scale =
    LONGEST_SIDE / Math.max(1, image.naturalWidth, image.naturalHeight);
  return draw(
    image,
    Math.max(1, Math.round(image.naturalWidth * scale)),
    Math.max(1, Math.round(image.naturalHeight * scale))
  );
};

const cutOut = async (picture: HTMLCanvasElement): Promise<ImageData> => {
  const { bgRemovalQuality } = useAppSettingsStore.getState();
  const front = await loadImage(
    await removeBackgroundAsync(
      picture.toDataURL("image/png"),
      BG_REMOVAL_MODEL_MAP[bgRemovalQuality]
    )
  );
  return pixelsOf(draw(front, picture.width, picture.height));
};

export interface OpenPicture {
  image: ImageData;
  /** The same picture with only what stands in front. */
  cutOut: () => Promise<ImageData>;
}

/** What needs a window; tests bring their own. */
export interface PictureTools {
  open: (source: PictureSource) => Promise<OpenPicture>;
  findText: typeof findText;
}

export const pictureTools: PictureTools = {
  open: async (source) => {
    const picture = await loadPicture(source);
    return { image: pixelsOf(picture), cutOut: () => cutOut(picture) };
  },
  findText,
};
