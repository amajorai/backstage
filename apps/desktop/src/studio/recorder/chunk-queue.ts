// Ordered writer for MediaRecorder chunks. `dataavailable` fires every second;
// each Blob is read and appended to one file through the native chunk calls.
// Reading a Blob is async, so two chunks could finish reading out of order:
// the queue runs every step (read, append) on one promise chain, so chunk N is
// on disk before chunk N+1 is even read. No chunk is ever dropped: a failed
// append is retried, and when it still fails the queue stops and reports the
// error (a file with a hole would not play), it does not skip ahead.

export interface ChunkSink {
  /** Opens the file and returns its handle id. */
  open: () => Promise<string>;
  append: (handleId: string, bytes: Uint8Array) => Promise<void>;
  close: (handleId: string) => Promise<void>;
}

export interface ChunkQueue {
  /** Queues a chunk. Empty chunks are skipped (MediaRecorder sends some). */
  push: (chunk: Blob) => void;
  /** Resolves when every chunk pushed so far is written (or the queue failed). */
  flush: () => Promise<void>;
  /** Writes what is queued, then closes the file. Safe to call twice. */
  close: () => Promise<void>;
  /** Number of chunks written. */
  readonly written: number;
  /** The first write error, as a sentence, or null. */
  readonly error: string | null;
}

/** Attempts per chunk before the queue gives up. */
export const CHUNK_WRITE_ATTEMPTS = 2;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const toBytes = async (chunk: Blob): Promise<Uint8Array> =>
  new Uint8Array(await chunk.arrayBuffer());

export const createChunkQueue = (sink: ChunkSink): ChunkQueue => {
  let handle: Promise<string> | null = null;
  let chain: Promise<void> = Promise.resolve();
  let written = 0;
  let error: string | null = null;
  let closing: Promise<void> | null = null;

  // The file is opened lazily with the first chunk, inside the chain, so an
  // open failure is reported like a write failure.
  const openOnce = (): Promise<string> => {
    if (!handle) {
      handle = sink.open();
    }
    return handle;
  };

  const writeChunk = async (chunk: Blob): Promise<void> => {
    if (error !== null) {
      return;
    }
    try {
      const id = await openOnce();
      const bytes = await toBytes(chunk);
      let lastError: unknown = null;
      for (let attempt = 0; attempt < CHUNK_WRITE_ATTEMPTS; attempt++) {
        try {
          await sink.append(id, bytes);
          written += 1;
          return;
        } catch (appendError) {
          lastError = appendError;
        }
      }
      error = messageOf(lastError);
    } catch (openError) {
      error = messageOf(openError);
    }
  };

  return {
    push: (chunk) => {
      if (chunk.size === 0 || closing) {
        return;
      }
      chain = chain.then(() => writeChunk(chunk));
    },
    flush: () => chain,
    close: () => {
      if (!closing) {
        closing = (async () => {
          await chain;
          if (handle) {
            try {
              await sink.close(await handle);
            } catch (closeError) {
              error ??= messageOf(closeError);
            }
          }
        })();
      }
      return closing;
    },
    get written() {
      return written;
    },
    get error() {
      return error;
    },
  };
};
