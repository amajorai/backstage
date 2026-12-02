/**
 * `FileReader.readAsDataURL` for tests: bun has `Blob` and `File` but no
 * `FileReader`. The data URL is built the way a browser builds it, from the
 * blob's type (or `application/octet-stream`) and its bytes in base64. Set
 * `failNext` to make the next read call `onerror`. The earlier global comes
 * back after the file.
 */
import { afterAll } from "bun:test";

export interface FakeFileReaderControl {
  /** When true, the next read fails and the switch turns off again. */
  failNext: boolean;
}

export function installFakeFileReader(): FakeFileReaderControl {
  const control: FakeFileReaderControl = { failNext: false };

  class FakeFileReader {
    result: string | null = null;
    error: Error | null = null;
    onload: ((event: unknown) => void) | null = null;
    onloadend: ((event: unknown) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;

    readAsDataURL(blob: Blob): void {
      const fail = control.failNext;
      control.failNext = false;
      blob.arrayBuffer().then((buffer) => {
        if (fail) {
          this.error = new Error("read failed");
          this.onerror?.(this.error);
          this.onloadend?.({ target: this });
          return;
        }
        const type = blob.type || "application/octet-stream";
        this.result = `data:${type};base64,${Buffer.from(buffer).toString("base64")}`;
        this.onload?.({ target: this });
        this.onloadend?.({ target: this });
      });
    }
  }

  const globals = globalThis as Record<string, unknown>;
  const earlier = globals.FileReader;
  globals.FileReader = FakeFileReader;
  afterAll(() => {
    globals.FileReader = earlier;
  });
  return control;
}
