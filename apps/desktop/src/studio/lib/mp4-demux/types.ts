// What the MP4 reader hands out, and the byte source it reads from.

export interface ByteSource {
  /** Bytes from `offset`, at most `length`. Shorter only at the end of the file. */
  read: (offset: number, length: number) => Promise<Uint8Array>;
}

export interface Mp4Sample {
  /** Position of the frame's bytes in the file. */
  offset: number;
  size: number;
  /** Decode time in microseconds. */
  dtsUs: number;
  /** Presentation time in microseconds, edit list applied. */
  ptsUs: number;
  durationUs: number;
  keyframe: boolean;
}

export interface Mp4VideoTrack {
  /** WebCodecs codec string, for example `avc1.64002a`. */
  codec: string;
  /** The `avcC` record: `VideoDecoderConfig.description`. */
  description: Uint8Array;
  width: number;
  height: number;
  /** In decode order, the order a decoder must be fed. */
  samples: Mp4Sample[];
}
