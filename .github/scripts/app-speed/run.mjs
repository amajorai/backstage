// Speed inside the app (run with Bun on a Windows runner, app-speed.yml).
//
//   bun run.mjs <output folder> <head.exe> [<base.exe>]
//
// Starts each build on the same example data (data.py) and measures opening,
// the canvas, typing, playback, scrubbing, the library, idle processor use
// and memory in the running window. Base and head take turns, so that a slow
// minute of the runner hits both. HEAD_NAME and BASE_NAME label the table;
// ROUNDS is how often each build is measured. Exit code 1 when head is
// clearly slower than base, or a number is missing.
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { powershell, sleep, startApp } from "./app.mjs";
import { compare } from "./report.mjs";
import { PASSES } from "./scenarios.mjs";

const [outArg, head, base] = process.argv.slice(2);
const out = resolve(outArg);
const rounds = Number(process.env.ROUNDS || 2);
const names = { head: process.env.HEAD_NAME || "head", base: process.env.BASE_NAME || "base" };
const builds = base ? { base, head } : { head };

const APP_ID = "com.backstage.desktop";
const data = join(process.env.APPDATA, APP_ID);
const browserData = join(process.env.LOCALAPPDATA, APP_ID);
const template = join(process.env.RUNNER_TEMP ?? out, "app-speed-template");
/** What a pass can change; the rest of the example data stays in place. */
const EDITED = ["settings.json", "gallery.db", "thumbnails/sp-heavy", "thumbnails/sp-light", "recordings/sp-video/project.json"];

async function seed() {
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "settings.json"), JSON.stringify({ onboarding_completed: true, app_theme: "dark" }));
  const app = await startApp(base ?? head, out);
  await sleep(8000);
  await app.stop();
  const { status } = spawnSync("python", [new URL("./data.py", import.meta.url).pathname.replace(/^\/(\w:)/, "$1"), data], { stdio: "inherit" });
  if (status !== 0) throw new Error("the example data could not be made");
  for (const file of EDITED) cpSync(join(data, file), join(template, file), { recursive: true });
}

function restore() {
  for (const file of readdirSync(data)) if (/^gallery\.db-/.test(file)) rmSync(join(data, file));
  for (const file of EDITED) {
    rmSync(join(data, file), { recursive: true, force: true });
    cpSync(join(template, file), join(data, file), { recursive: true });
  }
  if (existsSync(browserData)) rmSync(browserData, { recursive: true, force: true, maxRetries: 10, retryDelay: 1000 });
}

const values = Object.fromEntries(Object.keys(builds).map((name) => [name, {}]));
const errors = [];

async function pass(build, round, scenarios) {
  restore();
  const app = await startApp(builds[build], join(out, build));
  app.window("maximized");
  await app.until('__speed.ready("Home")', 60_000, "the library");
  await sleep(6000);
  for (const [name, scenario] of Object.entries(scenarios)) {
    try {
      const numbers = await scenario(app);
      for (const [key, value] of Object.entries(numbers)) {
        if (Number.isFinite(value)) (values[build][key] ??= []).push(value);
      }
      console.log(`${build} ${round} ${name}: ${JSON.stringify(numbers)}`);
    } catch (error) {
      errors.push(`${build}, round ${round}, ${name}: ${error.message}`);
      console.log(`::warning::${errors.at(-1)}`);
      await app.picture(`failed-${round}-${name}`).catch(() => {});
    }
  }
  await app.stop();
}

mkdirSync(out, { recursive: true });
powershell("Set-DisplayResolution -Width 1920 -Height 1080 -Force");
await seed();
for (let round = 1; round <= rounds; round++) {
  for (const scenarios of PASSES) {
    for (const build of Object.keys(builds)) {
      await pass(build, round, scenarios).catch((error) => {
        errors.push(`${build}, round ${round}: ${error.message}`);
        console.log(`::warning::${errors.at(-1)}`);
        spawnSync("taskkill", ["/IM", "backstage.exe", "/T", "/F"]);
      });
    }
  }
}

const { table, back, missing } = compare(values, names);
const text = [
  "## Speed inside the app",
  "",
  table,
  "",
  "A GitHub runner has no graphics card: it draws and decodes on the processor, so frames per second are lower than on a real computer. The work per frame is what the window's own thread needs.",
  ...(errors.length ? ["", ...errors.map((error) => `- ${error}`)] : []),
  "",
].join("\n");
writeFileSync(join(out, "report.md"), text);
writeFileSync(join(out, "report.json"), JSON.stringify({ names, values, errors }, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
console.log(text);
if (back.length) console.log(`::error::Clearly slower than ${names.base}: ${back.join("; ")}`);
if (missing.length) console.log(`::error::No number for: ${missing.join("; ")}`);
process.exit(back.length || missing.length ? 1 : 0);
