#!/usr/bin/env bun
/**
 * Keeps source files under MAX_LINES lines.
 *
 * Usage:
 *   bun scripts/check-file-lines.ts                    check staged files (pre-commit)
 *   bun scripts/check-file-lines.ts --all              check every tracked file
 *   bun scripts/check-file-lines.ts --update-baseline  shrink the baseline after a split
 *
 * Files that were already too long when the limit came in are listed in
 * scripts/file-lines-baseline.json with their line count at that time. They may
 * shrink but never grow. --update-baseline only lowers counts and drops files
 * that are now under the limit; it never adds a file.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MAX_LINES = 499;
const BASELINE_PATH = join(import.meta.dirname, "file-lines-baseline.json");

const CHECKED_EXTENSIONS = new Set([
  "astro",
  "cjs",
  "css",
  "cts",
  "html",
  "js",
  "jsx",
  "mjs",
  "mts",
  "py",
  "rs",
  "scss",
  "sh",
  "svelte",
  "ts",
  "tsx",
  "vue",
]);

const EXCLUDED_PATTERNS = [
  /(^|\/)node_modules\//,
  /(^|\/)dist\//,
  /(^|\/)gen\//,
  /(^|\/)target\//,
  /\.gen\.[cm]?[jt]sx?$/,
  /\.min\.(js|css)$/,
  /\.d\.ts$/,
];

const EXTENSION_PATTERN = /\.([^./]+)$/;
const NEWLINE = 10;

type Baseline = Record<string, number>;

const MAX_GIT_OUTPUT_BYTES = 256 * 1024 * 1024;

function git(args: string[]): Uint8Array {
  const result = spawnSync("git", args, { maxBuffer: MAX_GIT_OUTPUT_BYTES });
  if (result.status !== 0) {
    throw new Error(
      `git ${args.join(" ")} failed: ${result.stderr?.toString().trim()}`
    );
  }
  return result.stdout;
}

function listFiles(staged: boolean): string[] {
  const args = staged
    ? ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]
    : ["ls-files", "-z"];
  return new TextDecoder()
    .decode(git(args))
    .split("\0")
    .filter((file) => file.length > 0);
}

function isChecked(file: string): boolean {
  const extension = EXTENSION_PATTERN.exec(file)?.[1]?.toLowerCase();
  if (!(extension && CHECKED_EXTENSIONS.has(extension))) {
    return false;
  }
  return !EXCLUDED_PATTERNS.some((pattern) => pattern.test(file));
}

function countLines(bytes: Uint8Array): number {
  if (bytes.length === 0) {
    return 0;
  }
  let lines = 0;
  for (const byte of bytes) {
    if (byte === NEWLINE) {
      lines += 1;
    }
  }
  return bytes.at(-1) === NEWLINE ? lines : lines + 1;
}

function readContent(file: string, staged: boolean): Uint8Array {
  // Staged mode reads the index, so partly staged files are judged by what is committed.
  return staged ? git(["show", `:${file}`]) : readFileSync(file);
}

function loadBaseline(): Baseline {
  try {
    return JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Baseline;
  } catch {
    return {};
  }
}

function saveBaseline(baseline: Baseline): void {
  const sorted = Object.fromEntries(
    Object.entries(baseline).sort(([a], [b]) => a.localeCompare(b))
  );
  writeFileSync(BASELINE_PATH, `${JSON.stringify(sorted, null, 2)}\n`);
}

function updateBaseline(): void {
  const baseline = loadBaseline();
  const tracked = new Set(listFiles(false));
  const next: Baseline = {};
  let removed = 0;
  for (const [file, allowed] of Object.entries(baseline)) {
    const lines = tracked.has(file) ? countLines(readFileSync(file)) : 0;
    if (lines > MAX_LINES) {
      next[file] = Math.min(lines, allowed);
    } else {
      removed += 1;
    }
  }
  saveBaseline(next);
  process.stdout.write(
    `Baseline updated: ${Object.keys(next).length} files left, ${removed} removed.\n`
  );
}

function check(staged: boolean): number {
  const baseline = loadBaseline();
  const failures: string[] = [];
  for (const file of listFiles(staged).filter(isChecked)) {
    const lines = countLines(readContent(file, staged));
    const allowed = baseline[file];
    if (allowed === undefined && lines > MAX_LINES) {
      failures.push(`  ${file}: ${lines} lines (max ${MAX_LINES})`);
    } else if (allowed !== undefined && lines > allowed) {
      failures.push(
        `  ${file}: ${lines} lines, grew past its baseline of ${allowed}. Split it instead of adding to it.`
      );
    }
  }
  if (failures.length === 0) {
    return 0;
  }
  process.stderr.write(
    `\nFiles must stay under 500 lines. Split these into smaller modules:\n${failures.join("\n")}\n\nAfter splitting a baselined file, run: bun run lines:baseline\n\n`
  );
  return 1;
}

const flags = new Set(process.argv.slice(2));
if (flags.has("--update-baseline")) {
  updateBaseline();
} else {
  process.exitCode = check(!flags.has("--all"));
}
