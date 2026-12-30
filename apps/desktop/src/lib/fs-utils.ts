import {
  exists,
  mkdir,
  remove,
  rename,
  writeFile,
} from "@tauri-apps/plugin-fs";

/** Create a directory (and parents) if it doesn't already exist. */
export async function ensureDir(path: string): Promise<void> {
  if (!(await exists(path))) {
    await mkdir(path, { recursive: true });
  }
}

/**
 * Write a file whole or not at all: the bytes go to a file next to it, which
 * then takes its place. A crash or a full disk halfway leaves the old file.
 * The name is unique because two tabs can save the same project at once.
 */
export async function writeFileWhole(
  path: string,
  bytes: Uint8Array
): Promise<void> {
  const tempPath = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    await writeFile(tempPath, bytes);
    await rename(tempPath, path);
  } catch (error) {
    await remove(tempPath).catch(() => undefined);
    throw error;
  }
}

/** Decode the base64 portion of a `data:<mime>;base64,...` URL to raw bytes. */
export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1];
  if (!base64) {
    throw new Error("Invalid data URL: missing base64 content");
  }
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/** Encode raw bytes as a `data:<mime>;base64,...` URL. */
export function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  const base64 = btoa(binary);
  return `data:${mimeType};base64,${base64}`;
}
