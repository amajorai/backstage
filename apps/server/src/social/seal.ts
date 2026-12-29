import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

const VERSION = "v1";
const IV_BYTES = 12;

/**
 * Encrypts a value for the database (AES-256-GCM). The purpose names whose
 * secret it is and what for: copied onto another record it no longer opens.
 */
export function seal(key: Buffer, purpose: string, value: unknown): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(purpose));
  const sealed = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return [VERSION, iv, sealed, cipher.getAuthTag()]
    .map((part) =>
      typeof part === "string" ? part : part.toString("base64url")
    )
    .join(".");
}

/** The value again, or null when it was changed or sealed with another key. */
export function unseal<T>(
  key: Buffer,
  purpose: string,
  sealed: string
): T | null {
  const [version, iv, body, tag] = sealed.split(".");
  if (version !== VERSION || !(iv && body && tag)) {
    return null;
  }
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(iv, "base64url"),
      { authTagLength: 16 }
    );
    decipher.setAAD(Buffer.from(purpose));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const text = Buffer.concat([
      decipher.update(Buffer.from(body, "base64url")),
      decipher.final(),
    ]).toString("utf8");
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/** A one-way name for a value that must not be readable in the database. */
export function digest(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}
