import { logger } from "@/lib/logger";
import { useGalleryStore } from "@/stores/use-gallery-store";

export interface ImageSource {
  /** Name of the new project, and how a failure names it. */
  name: string;
  /** The picture as a data URL. */
  load: () => string | Promise<string>;
}

export interface AddedImages {
  added: number;
  /** Names of the images that could not be read or stored. */
  failed: string[];
}

/**
 * Adds images to the gallery one after the other, each loaded only when its
 * turn comes. One that cannot be read or stored does not stop the rest.
 */
export async function addImages(
  sources: readonly ImageSource[]
): Promise<AddedImages> {
  const failed: string[] = [];
  for (const { load, name } of sources) {
    try {
      await useGalleryStore.getState().addThumbnail(await load(), name);
    } catch (error) {
      logger.error({ err: error, name }, "[Gallery] Could not add an image");
      failed.push(name);
    }
  }
  return { added: sources.length - failed.length, failed };
}
