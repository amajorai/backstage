/**
 * Every UI sound as a no-op, for component tests that render without a
 * window (`lib/sounds.ts` reads the app settings store, which needs one).
 *
 * Bun applies a module mock to the rest of the run, so the mock must keep
 * every name `lib/sounds.ts` exports: a mock without `click` breaks each later
 * test file that imports it. The names come from the one destructured
 * `export const { click, success, ... } = createSounds(...)` there.
 */
import { mock } from "bun:test";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../lib/sounds.ts", import.meta.url),
  "utf8"
);

export const SOUND_NAMES = (source.match(/export const \{([^}]*)\}/)?.[1] ?? "")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);

if (!SOUND_NAMES.includes("click")) {
  throw new Error(
    "lib/sounds.ts no longer exports its sounds as one `export const { ... }`; update test-support/mute-sounds.ts"
  );
}

/** Replaces `@/lib/sounds` with no-op sounds of the same names. */
export function muteSounds(): void {
  mock.module("@/lib/sounds", () =>
    Object.fromEntries(SOUND_NAMES.map((name) => [name, () => undefined]))
  );
}
