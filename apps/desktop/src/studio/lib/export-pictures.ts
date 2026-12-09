// The export's decoded pictures: one frame reader per media file and lane,
// so the two clips of a transition decode side by side and each reader
// reads its clip front to back (a reader's picture is valid only until its
// next read). Lanes come from `assignLanes`, the same as the preview's.

import type { Picture, PlannedPicture } from "@/studio/lib/frame-plan";
import type { FrameReader } from "@/studio/lib/frame-reader/types";
import { assignLanes } from "@/studio/lib/playback-plan";

/** What a reader needs to know about its media file. */
export interface PictureFile {
  /** Source time of the file's first frame. */
  offsetMs: number;
  width: number;
  height: number;
}

export interface PictureSource {
  file: PictureFile;
  /** Opens one more reader of the file. */
  open: () => Promise<FrameReader>;
}

interface MediaReaders {
  source: PictureSource;
  readers: FrameReader[];
  lanes: Map<string, number>;
}

export class PictureReaders {
  private readonly sourceOf: (mediaId: string) => PictureSource | null;
  private readonly media = new Map<string, MediaReaders | null>();

  /** `sourceOf` returns null for media without a picture to read. */
  constructor(sourceOf: (mediaId: string) => PictureSource | null) {
    this.sourceOf = sourceOf;
  }

  /** Lanes a media file has opened. */
  readerCount(mediaId: string): number {
    return this.media.get(mediaId)?.readers.length ?? 0;
  }

  /**
   * Decodes every picture of one output frame, by clip key. A picture whose
   * media has no reader is left out (drawn black).
   */
  async read(
    pictures: readonly PlannedPicture[]
  ): Promise<Map<string, Picture>> {
    const out = new Map<string, Picture>();
    const byMedia = new Map<string, PlannedPicture[]>();
    for (const picture of pictures) {
      const group = byMedia.get(picture.mediaId) ?? [];
      group.push(picture);
      byMedia.set(picture.mediaId, group);
    }
    for (const [mediaId, group] of byMedia) {
      const entry = this.entry(mediaId);
      if (!entry) {
        continue;
      }
      entry.lanes = assignLanes(
        entry.lanes,
        group.map((picture) => picture.key)
      );
      for (const picture of group) {
        const reader = await this.reader(
          entry,
          entry.lanes.get(picture.key) ?? 0
        );
        const { file } = entry.source;
        const frame = await reader.frameAt(picture.sourceMs - file.offsetMs);
        out.set(picture.key, {
          image: frame.image,
          width: frame.width || file.width,
          height: frame.height || file.height,
        });
      }
    }
    return out;
  }

  close(): void {
    for (const entry of this.media.values()) {
      for (const reader of entry?.readers ?? []) {
        reader.close();
      }
    }
    this.media.clear();
  }

  private entry(mediaId: string): MediaReaders | null {
    if (!this.media.has(mediaId)) {
      const source = this.sourceOf(mediaId);
      this.media.set(
        mediaId,
        source ? { source, readers: [], lanes: new Map() } : null
      );
    }
    return this.media.get(mediaId) ?? null;
  }

  private async reader(
    entry: MediaReaders,
    lane: number
  ): Promise<FrameReader> {
    while (entry.readers.length <= lane) {
      entry.readers.push(await entry.source.open());
    }
    return entry.readers[lane];
  }
}
