// Wire format of a collaboration session.
//
// Every message is one frame:
//   4 bytes  magic "BKCL"
//   2 bytes  protocol version (big endian)
//   4 bytes  header length N (big endian)
//   N bytes  header, UTF-8 JSON ({ type, ...fields })
//   rest     binary payload (Loro bytes or an encoded version vector)
//
// The version sits before anything else, so a peer can always tell that a
// frame comes from an incompatible app and say so, instead of failing on a
// field it does not understand. The `reject` header is frozen: every version
// reads it, whatever protocol the frame carries.

import {
  MAX_ACTIVITY_LENGTH,
  MAX_FRAME_BYTES,
  MAX_HEADER_BYTES,
  MAX_ID_LENGTH,
  MAX_NAME_LENGTH,
} from "@/collab/limits";
import { COLLAB_DOC_SCHEMA_VERSION } from "@/collab/schema";
import { clamp } from "@/studio/lib/math";

/**
 * Wire protocol. Bump when a message changes in a way an older peer would
 * misread. Peers must speak the same protocol.
 */
export const COLLAB_PROTOCOL_VERSION = 1;

const MAGIC = [0x42, 0x4b, 0x43, 0x4c] as const; // "BKCL"
const PREFIX_BYTES = 10;

export type SessionRole = "host" | "guest";

/** Who a peer is, as shown to the others. */
export interface PeerIdentity {
  name: string;
  /** CSS color of the peer's avatar, cursor and playhead. */
  color: string;
}

/** What a peer is looking at. Ephemeral: never stored in the document. */
export interface PresenceState {
  /** Playhead in output time (ms), null when unknown. */
  playheadMs: number | null;
  selection: { kind: "clip" | "zoom"; id: string } | null;
  /** Pointer over the editor, normalized to the hovered area (0 to 1). */
  cursor: { area: "timeline" | "preview"; x: number; y: number } | null;
  /** Free text such as "trimming", shown as a hint next to the avatar. */
  activity?: string;
}

export type RejectCode = "protocol" | "schema" | "role";

export type CollabMessage =
  | {
      type: "hello";
      protocol: number;
      docSchema: number;
      role: SessionRole;
      user: PeerIdentity;
      /** Loro peer id the sender's changes carry (`change-owners.ts`). */
      docPeerId?: string;
      /** Encoded Loro version vector of the sender's document. */
      version: Uint8Array;
    }
  | {
      type: "reject";
      code: RejectCode;
      reason: string;
      protocol: number;
      docSchema: number;
    }
  | {
      type: "update";
      /** Peer that made the change (the host relays others' updates). */
      origin: string;
      /** Loro update bytes. */
      bytes: Uint8Array;
    }
  | {
      type: "snapshot-request";
      /** Version the requester has; null asks for a full snapshot. */
      version: Uint8Array | null;
    }
  | {
      type: "snapshot";
      /** Loro snapshot, or the updates since the requested version. */
      bytes: Uint8Array;
    }
  | {
      type: "presence";
      peerId: string;
      user: PeerIdentity;
      /** Increases with each presence the peer sends; older ones are ignored. */
      seq: number;
      state: PresenceState;
    }
  | { type: "bye"; peerId: string };

export type CollabMessageType = CollabMessage["type"];

/** A frame that is not a collaboration message at all, or is damaged. */
export class CollabProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CollabProtocolError";
  }
}

/** A peer runs an app whose collaboration protocol or layout differs. */
export class CollabVersionError extends Error {
  readonly code: RejectCode;
  readonly local: number;
  readonly remote: number;

  constructor(code: RejectCode, local: number, remote: number) {
    super(describeIncompatibility(code, local, remote));
    this.name = "CollabVersionError";
    this.code = code;
    this.local = local;
    this.remote = remote;
  }
}

const describeIncompatibility = (
  code: RejectCode,
  local: number,
  remote: number
): string => {
  if (code === "role") {
    return "Both apps tried to host the same session. Only one teammate can host.";
  }
  const what =
    code === "protocol" ? "collaboration protocol" : "project document format";
  const newer = remote > local ? "the other app is newer" : "this app is newer";
  return `Cannot join: the other app uses ${what} ${remote}, this app uses ${local} (${newer}). Update Backstage on both computers to the same version.`;
};

/**
 * Checks a peer's hello. Returns the error to report (and to send back as a
 * `reject`), or null when the peer can join.
 */
export const checkHello = (
  hello: Extract<CollabMessage, { type: "hello" }>,
  localRole: SessionRole
): CollabVersionError | null => {
  if (hello.protocol !== COLLAB_PROTOCOL_VERSION) {
    return new CollabVersionError(
      "protocol",
      COLLAB_PROTOCOL_VERSION,
      hello.protocol
    );
  }
  if (hello.docSchema !== COLLAB_DOC_SCHEMA_VERSION) {
    return new CollabVersionError(
      "schema",
      COLLAB_DOC_SCHEMA_VERSION,
      hello.docSchema
    );
  }
  if (hello.role === localRole) {
    return new CollabVersionError("role", 0, 0);
  }
  return null;
};

/** This app's hello, with the versions it speaks. */
export const helloMessage = (
  role: SessionRole,
  user: PeerIdentity,
  document: { docPeerId: string; version: () => Uint8Array }
): CollabMessage => ({
  type: "hello",
  protocol: COLLAB_PROTOCOL_VERSION,
  docSchema: COLLAB_DOC_SCHEMA_VERSION,
  role,
  user,
  docPeerId: document.docPeerId,
  version: document.version(),
});

/** The `reject` that tells a peer why it cannot join (it reads any version). */
export const rejectMessageFor = (error: CollabVersionError): CollabMessage => ({
  type: "reject",
  code: error.code,
  reason: error.message,
  protocol: COLLAB_PROTOCOL_VERSION,
  docSchema: COLLAB_DOC_SCHEMA_VERSION,
});

/** The error a received `reject` stands for, from this app's side. */
export const errorOfReject = (
  message: Extract<CollabMessage, { type: "reject" }>
): CollabVersionError =>
  message.code === "schema"
    ? new CollabVersionError(
        "schema",
        COLLAB_DOC_SCHEMA_VERSION,
        message.docSchema
      )
    : new CollabVersionError(
        message.code,
        COLLAB_PROTOCOL_VERSION,
        message.protocol
      );

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const EMPTY = new Uint8Array(0);

/** Splits a message into its JSON header and its binary payload. */
const splitMessage = (
  message: CollabMessage
): { header: Record<string, unknown>; payload: Uint8Array } => {
  switch (message.type) {
    case "hello": {
      const { version, ...header } = message;
      return { header, payload: version };
    }
    case "update": {
      const { bytes, ...header } = message;
      return { header, payload: bytes };
    }
    case "snapshot-request": {
      const { version, ...header } = message;
      return {
        header: { ...header, hasVersion: version !== null },
        payload: version ?? EMPTY,
      };
    }
    case "snapshot": {
      const { bytes, ...header } = message;
      return { header, payload: bytes };
    }
    default:
      return { header: { ...message }, payload: EMPTY };
  }
};

/** Encodes a message as one frame. `protocol` is only overridden by tests. */
export const encodeMessage = (
  message: CollabMessage,
  protocol: number = COLLAB_PROTOCOL_VERSION
): Uint8Array => {
  const { header, payload } = splitMessage(message);
  const headerBytes = encoder.encode(JSON.stringify(header));
  const frame = new Uint8Array(
    PREFIX_BYTES + headerBytes.length + payload.length
  );
  frame.set(MAGIC, 0);
  const view = new DataView(frame.buffer);
  view.setUint16(4, protocol);
  view.setUint32(6, headerBytes.length);
  frame.set(headerBytes, PREFIX_BYTES);
  frame.set(payload, PREFIX_BYTES + headerBytes.length);
  return frame;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const requireString = (
  header: Record<string, unknown>,
  key: string
): string => {
  const value = header[key];
  if (typeof value !== "string") {
    throw new CollabProtocolError(`Message field "${key}" is missing`);
  }
  return value;
};

const requireNumber = (
  header: Record<string, unknown>,
  key: string
): number => {
  const value = header[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new CollabProtocolError(`Message field "${key}" is missing`);
  }
  return value;
};

/** An id is compared and sent on, so a longer one is refused, never cut. */
const requireId = (header: Record<string, unknown>, key: string): string => {
  const value = requireString(header, key);
  if (value.length === 0 || value.length > MAX_ID_LENGTH) {
    throw new CollabProtocolError(`Message field "${key}" is invalid`);
  }
  return value;
};

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * Who a peer says it is. A long name is cut, and a colour that is not a plain
 * hex value becomes empty: the display then picks one (`peerColors`).
 */
const readIdentity = (value: unknown): PeerIdentity => {
  if (!isRecord(value)) {
    throw new CollabProtocolError('Message field "user" is missing');
  }
  const color = requireString(value, "color");
  return {
    name: requireString(value, "name").slice(0, MAX_NAME_LENGTH),
    color: HEX_COLOR.test(color) ? color : "",
  };
};

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const readSelection = (value: unknown): PresenceState["selection"] => {
  if (!isRecord(value) || (value.kind !== "clip" && value.kind !== "zoom")) {
    return null;
  }
  return { kind: value.kind, id: requireId(value, "id") };
};

const readCursor = (value: unknown): PresenceState["cursor"] => {
  if (
    !(isRecord(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y)) ||
    (value.area !== "timeline" && value.area !== "preview")
  ) {
    return null;
  }
  return {
    area: value.area,
    x: clamp(value.x, 0, 1),
    y: clamp(value.y, 0, 1),
  };
};

/** Only the known fields, each checked: the host passes the result on. */
const readPresence = (value: unknown): PresenceState => {
  if (!isRecord(value)) {
    throw new CollabProtocolError('Message field "state" is missing');
  }
  const state: PresenceState = {
    playheadMs: isFiniteNumber(value.playheadMs) ? value.playheadMs : null,
    selection: readSelection(value.selection),
    cursor: readCursor(value.cursor),
  };
  return typeof value.activity === "string"
    ? { ...state, activity: value.activity.slice(0, MAX_ACTIVITY_LENGTH) }
    : state;
};

const readRole = (value: unknown): SessionRole => {
  if (value !== "host" && value !== "guest") {
    throw new CollabProtocolError('Message field "role" is invalid');
  }
  return value;
};

const DOC_PEER_ID = /^\d{1,20}$/;

const readDocPeerId = (value: unknown): string | undefined =>
  typeof value === "string" && DOC_PEER_ID.test(value) ? value : undefined;

const readRejectCode = (value: unknown): RejectCode =>
  value === "schema" || value === "role" ? value : "protocol";

const buildMessage = (
  header: Record<string, unknown>,
  payload: Uint8Array
): CollabMessage => {
  switch (header.type) {
    case "hello":
      return {
        type: "hello",
        protocol: requireNumber(header, "protocol"),
        docSchema: requireNumber(header, "docSchema"),
        role: readRole(header.role),
        user: readIdentity(header.user),
        docPeerId: readDocPeerId(header.docPeerId),
        version: payload,
      };
    case "update":
      return {
        type: "update",
        origin: requireId(header, "origin"),
        bytes: payload,
      };
    case "snapshot-request":
      return {
        type: "snapshot-request",
        version: header.hasVersion === true ? payload : null,
      };
    case "snapshot":
      return { type: "snapshot", bytes: payload };
    case "presence":
      return {
        type: "presence",
        peerId: requireId(header, "peerId"),
        user: readIdentity(header.user),
        seq: requireNumber(header, "seq"),
        state: readPresence(header.state),
      };
    case "bye":
      return { type: "bye", peerId: requireId(header, "peerId") };
    default:
      throw new CollabProtocolError(
        `Unknown message type "${String(header.type).slice(0, MAX_ID_LENGTH)}"`
      );
  }
};

/**
 * Decodes a frame. Throws `CollabVersionError` for a frame of another
 * protocol version (except `reject`, which every version reads) and
 * `CollabProtocolError` for anything malformed.
 */
export const decodeMessage = (frame: Uint8Array): CollabMessage => {
  if (frame.length < PREFIX_BYTES || MAGIC.some((b, i) => frame[i] !== b)) {
    throw new CollabProtocolError("Not a Backstage collaboration message");
  }
  if (frame.length > MAX_FRAME_BYTES) {
    throw new CollabProtocolError("Collaboration message is too large");
  }
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const protocol = view.getUint16(4);
  const headerLength = view.getUint32(6);
  if (headerLength > MAX_HEADER_BYTES) {
    throw new CollabProtocolError("Collaboration message header is too large");
  }
  const headerEnd = PREFIX_BYTES + headerLength;
  if (headerEnd > frame.length) {
    throw new CollabProtocolError("Collaboration message is truncated");
  }
  let header: unknown;
  try {
    header = JSON.parse(
      decoder.decode(frame.subarray(PREFIX_BYTES, headerEnd))
    );
  } catch {
    throw new CollabProtocolError("Collaboration message header is damaged");
  }
  if (!isRecord(header)) {
    throw new CollabProtocolError("Collaboration message header is damaged");
  }
  if (header.type === "reject") {
    return {
      type: "reject",
      code: readRejectCode(header.code),
      reason: typeof header.reason === "string" ? header.reason : "",
      protocol: typeof header.protocol === "number" ? header.protocol : 0,
      docSchema: typeof header.docSchema === "number" ? header.docSchema : 0,
    };
  }
  if (protocol !== COLLAB_PROTOCOL_VERSION) {
    throw new CollabVersionError("protocol", COLLAB_PROTOCOL_VERSION, protocol);
  }
  return buildMessage(header, frame.slice(headerEnd));
};
