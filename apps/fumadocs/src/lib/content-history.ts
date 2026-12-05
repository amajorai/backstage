import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT_MS = 10_000;

/**
 * Committed page dates, keyed by the page path relative to apps/fumadocs
 * (`content/docs/...mdx`). The Docker image (apps/fumadocs/Dockerfile) copies
 * the tree without .git (see .dockerignore), so it reads the dates from this
 * file instead of the history. Written by `bun run timestamps` and by the
 * pre-commit hook.
 */
export const MANIFEST_FILE = "content-timestamps.json";

/** The last commit date (author date, ISO 8601) of one file, or "" when Git has none. */
export async function gitDate(cwd: string, relativePath: string) {
  const { stdout } = await execFileAsync(
    "git",
    ["log", "-1", "--format=%aI", "--", relativePath],
    { cwd, encoding: "utf8", timeout: GIT_TIMEOUT_MS }
  );
  return stdout.trim();
}

/**
 * True only in a clone with its full history. A shallow clone dates every file
 * at its one commit, and a copy without Git (or without the git binary, as in
 * the Docker image) has no dates at all, so neither may be read as page dates.
 */
export async function hasFullHistory(cwd: string) {
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["rev-parse", "--is-shallow-repository"],
      { cwd, encoding: "utf8", timeout: GIT_TIMEOUT_MS }
    );
    return stdout.trim() === "false";
  } catch {
    return false;
  }
}

/** The manifest's dates, or an empty map when the file is missing. */
export function readManifest(appDir: string): Record<string, string> {
  const file = path.join(appDir, MANIFEST_FILE);
  if (!existsSync(file)) {
    return {};
  }
  return JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
}

/** Manifest keys use forward slashes on every OS. */
export function manifestKey(appDir: string, filePath: string) {
  return path
    .relative(appDir, path.resolve(appDir, filePath))
    .split(path.sep)
    .join("/");
}

/**
 * A hook writes a staged page's date seconds before Git records the commit, so
 * a manifest date counts as current within this margin of the Git date.
 */
export const DATE_TOLERANCE_MS = 60 * 60 * 1000;

/** Pages whose manifest date is missing, extra or off from the Git date. */
export function staleEntries(
  expected: Record<string, string>,
  actual: Record<string, string>,
  toleranceMs = DATE_TOLERANCE_MS
) {
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  return [...keys].sort().filter((key) => {
    const want = expected[key];
    const have = actual[key];
    if (want === undefined || have === undefined) {
      return true;
    }
    const gap = Math.abs(Date.parse(want) - Date.parse(have));
    return Number.isNaN(gap) || gap > toleranceMs;
  });
}

/**
 * The date lookup for the page dates: Git where the full history is there, the
 * committed manifest everywhere else. Nothing runs until the first lookup, so
 * importing this module has no side effects.
 */
export function createDateLookup(appDir: string) {
  let fullHistory: Promise<boolean> | undefined;
  let manifest: Record<string, string> | undefined;
  return async (filePath: string) => {
    const key = manifestKey(appDir, filePath);
    fullHistory ??= hasFullHistory(appDir);
    if (await fullHistory) {
      return gitDate(appDir, key);
    }
    manifest ??= readManifest(appDir);
    return manifest[key] ?? "";
  };
}
