import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  PAGE_DATES_FILE,
  type PageDates,
  stalePages,
} from "../src/lib/page-dates";
import { SITE_PAGES } from "../src/lib/site-pages";

// Writes or checks page-dates.json, the date each public page last changed,
// which the sitemap reads (see src/lib/page-dates.ts).
//   bun scripts/page-dates.ts            write it from the Git history
//   bun scripts/page-dates.ts --staged   same, pages with staged changes dated now
//   bun scripts/page-dates.ts --check    fail when it is out of date

const appDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = new Set(process.argv.slice(2));

const git = (...gitArgs: string[]) =>
  execFileSync("git", gitArgs, { cwd: appDir, encoding: "utf8" }).trim();

function collect(stagedNow: boolean): PageDates {
  const now = new Date().toISOString();
  const dates: PageDates = {};
  for (const page of SITE_PAGES) {
    const staged =
      stagedNow &&
      git("diff", "--cached", "--name-only", "--", ...page.sources) !== "";
    const date = staged
      ? now
      : git("log", "-1", "--format=%aI", "--", ...page.sources);
    if (date) {
      dates[page.path] = date;
    }
  }
  return dates;
}

function main(): number {
  if (git("rev-parse", "--is-shallow-repository") !== "false") {
    process.stdout.write(
      `${PAGE_DATES_FILE}: skipped, this clone has no full Git history\n`
    );
    return 0;
  }
  const file = path.join(appDir, PAGE_DATES_FILE);
  if (args.has("--check")) {
    const committed = JSON.parse(readFileSync(file, "utf8")) as PageDates;
    const stale = stalePages(collect(false), committed);
    if (stale.length > 0) {
      process.stderr.write(
        `${PAGE_DATES_FILE} is out of date for ${stale.join(", ")}\nRun: bun run --cwd apps/web page-dates, then commit the file.\n`
      );
      return 1;
    }
    process.stdout.write(`${PAGE_DATES_FILE}: current\n`);
    return 0;
  }
  const dates = collect(args.has("--staged"));
  writeFileSync(file, `${JSON.stringify(dates, null, 2)}\n`);
  process.stdout.write(
    `${PAGE_DATES_FILE}: ${Object.keys(dates).length} pages\n`
  );
  return 0;
}

process.exitCode = main();
