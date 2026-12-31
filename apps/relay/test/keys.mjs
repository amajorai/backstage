import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
} from "node:crypto";

const KEY_HEAD = Buffer.from("302e020100300506032b657004220420", "hex");

/** A computer of the test. The same name always has the same key. */
export function computer(name) {
  const key = createPrivateKey({
    format: "der",
    key: Buffer.concat([KEY_HEAD, createHash("sha256").update(name).digest()]),
    type: "pkcs8",
  });
  const der = createPublicKey(key).export({ format: "der", type: "spki" });
  const publicKey = der.subarray(-32);
  return {
    id: publicKey.toString("hex"),
    publicKey,
    sign: (message) => sign(null, message, key),
  };
}

// BLAKE3 for texts of one chunk (1024 bytes), as the specification has it.
const START = [
  0x6a_09_e6_67, 0xbb_67_ae_85, 0x3c_6e_f3_72, 0xa5_4f_f5_3a, 0x51_0e_52_7f,
  0x9b_05_68_8c, 0x1f_83_d9_ab, 0x5b_e0_cd_19,
];
const ORDER = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8];
const MIXES = [
  [0, 4, 8, 12],
  [1, 5, 9, 13],
  [2, 6, 10, 14],
  [3, 7, 11, 15],
  [0, 5, 10, 15],
  [1, 6, 11, 12],
  [2, 7, 8, 13],
  [3, 4, 9, 14],
];
const FIRST = 1;
const LAST = 2;
const ROOT = 8;
const CONTEXT = 32;
const MATERIAL = 64;

const turn = (value, bits) => (value >>> bits) | (value << (32 - bits));

function compress(chain, block, length, flags) {
  const state = Uint32Array.from([
    ...chain,
    ...START.slice(0, 4),
    0,
    0,
    length,
    flags,
  ]);
  let words = block;
  for (let round = 0; round < 7; round += 1) {
    for (const [at, [a, b, c, d]] of MIXES.entries()) {
      for (const [word, right, left] of [
        [words[at * 2], 16, 12],
        [words[at * 2 + 1], 8, 7],
      ]) {
        state[a] += state[b] + word;
        state[d] = turn(state[d] ^ state[a], right);
        state[c] += state[d];
        state[b] = turn(state[b] ^ state[c], left);
      }
    }
    const last = words;
    words = ORDER.map((from) => last[from]);
  }
  return Array.from({ length: 8 }, (_, at) => state[at] ^ state[at + 8]);
}

function hashChunk(key, bytes, kind) {
  const blocks = Math.max(1, Math.ceil(bytes.length / 64));
  let chain = key;
  for (let at = 0; at < blocks; at += 1) {
    const part = bytes.subarray(at * 64, at * 64 + 64);
    const block = Buffer.alloc(64);
    part.copy(block);
    const words = Array.from({ length: 16 }, (_, i) =>
      block.readUInt32LE(i * 4)
    );
    const flags =
      kind | (at === 0 ? FIRST : 0) | (at === blocks - 1 ? LAST | ROOT : 0);
    chain = compress(chain, words, part.length, flags);
  }
  return chain;
}

/** `blake3::derive_key`, which the relay uses for what a client signs. */
export function deriveKey(context, material) {
  const key = hashChunk(START, Buffer.from(context), CONTEXT);
  const words = hashChunk(key, material, MATERIAL);
  const out = Buffer.alloc(32);
  for (const [at, word] of words.entries()) {
    out.writeUInt32LE(word >>> 0, at * 4);
  }
  return out;
}
