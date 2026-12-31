import { createHash, type KeyObject, sign, verify } from "node:crypto";
import { z } from "zod";

/** A payload of at most 500 characters and an Ed25519 signature. */
const PASS = /^([A-Za-z0-9_-]{1,500})\.([A-Za-z0-9_-]{86})$/;
const ID_LENGTH = 32;

/** An iroh public key: 32 bytes in lowercase hex. */
export const endpointId = z.string().regex(/^[0-9a-f]{64}$/);
/** A team or a seat as the outside knows it: never Polar's own id. */
export const publicId = z.string().regex(/^[0-9a-f]{32}$/);

const payload = z.object({
  /** The one computer this seat token is good for. */
  endpoint: endpointId,
  /** Unix seconds. */
  exp: z.int().positive(),
  seat: publicId,
  team: publicId,
  v: z.literal(1),
});

export type Pass = Omit<z.infer<typeof payload>, "v">;

const hash = (text: string) => createHash("sha256").update(text).digest("hex");

export const teamIdOf = (licenseKeyId: string) =>
  hash(`team:${licenseKeyId}`).slice(0, ID_LENGTH);

export const seatIdOf = (activationId: string) =>
  hash(`seat:${activationId}`).slice(0, ID_LENGTH);

/** Stands for something secret or personal in the database. */
export const digestOf = (kind: string, text: string) => hash(`${kind}:${text}`);

/** `<payload>.<signature>`, signed over the ASCII bytes of the payload. */
export function signPass(
  key: KeyObject,
  { endpoint, exp, seat, team }: Pass
): string {
  const text = Buffer.from(
    JSON.stringify({ v: 1, endpoint, team, seat, exp })
  ).toString("base64url");
  const signature = sign(null, Buffer.from(text, "ascii"), key);
  return `${text}.${signature.toString("base64url")}`;
}

function parse(text: string): unknown {
  try {
    return JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

/** What a pass says, or null when we did not sign it. Does not look at `exp`. */
export function readPass(key: KeyObject, pass: string): Pass | null {
  const [, text, signature] = PASS.exec(pass) ?? [];
  if (!(text && signature)) {
    return null;
  }
  const good = verify(
    null,
    Buffer.from(text, "ascii"),
    key,
    Buffer.from(signature, "base64url")
  );
  const { data } = payload.safeParse(good ? parse(text) : null);
  if (!data) {
    return null;
  }
  const { endpoint, exp, seat, team } = data;
  return { endpoint, exp, seat, team };
}
