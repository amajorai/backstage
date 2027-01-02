// The download page while GitHub refuses the question for the newest release
// (#348). Runs as the walk of try.yml: -f parts=walk
// -f walk=.github/scripts/download-refused.mjs
//
// Builds the site again and starts it, both with an api.github.com that answers
// 403 as GitHub does over its limit. The page must still list every file, and
// every short address must lead to a file that exists. Pictures go to OUT.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const WEB = join(process.env.GITHUB_WORKSPACE, "apps/web");
const OUT = process.env.OUT;
const SITE = "http://localhost:3005";
const ADDRESSES = JSON.parse(process.env.ADDRESSES ?? "null") ?? [
  ...new Set(
    [
      ...readFileSync(join(WEB, "src/lib/release-files.ts"), "utf8").matchAll(
        /address: "([a-z-]+)"/g
      ),
    ].map((found) => found[1])
  ),
];
const REFUSED = join(OUT, "refused.log");
const PRELOAD = join(process.cwd(), "refuse.cjs");

let failed = 0;
const check = (name, ok, seen = "") => {
  failed += ok ? 0 : 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${seen ? ` (${seen})` : ""}`);
};
const refusals = () =>
  existsSync(REFUSED) ? readFileSync(REFUSED, "utf8").split("\n").length - 1 : 0;

writeFileSync(
  PRELOAD,
  `const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith("https://api.github.com/")) return real(input, init);
  require("node:fs").appendFileSync(${JSON.stringify(REFUSED)}, url + "\\n");
  return Promise.resolve(new Response('{"message":"API rate limit exceeded"}', {
    status: 403, headers: { "x-ratelimit-remaining": "0", "content-type": "application/json" },
  }));
};
`
);
const env = { ...process.env, NODE_OPTIONS: `--require ${PRELOAD}` };
rmSync(join(WEB, ".next"), { recursive: true, force: true });
execFileSync("node", [join(WEB, "node_modules/next/dist/bin/next"), "build"], {
  cwd: WEB,
  env,
  stdio: ["ignore", "ignore", "inherit"],
});
const built = refusals();
check("GitHub refused the question during the build", built > 0, `${built} times`);

const server = spawn(
  "node",
  [join(WEB, "node_modules/next/dist/bin/next"), "start", "-p", "3005"],
  { cwd: WEB, env, stdio: "ignore" }
);
try {
  for (let i = 0; i < 60; i++) {
    const up = await fetch(SITE).catch(() => null);
    if (up?.ok) {
      break;
    }
    await new Promise((done) => setTimeout(done, 1000));
  }
  const browser = await chromium.launch();
  for (const width of [1440, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 },
      isMobile: width === 390,
    });
    await page.goto(`${SITE}/download`, { waitUntil: "load" });
    await page.locator("#files").scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
    const text = await page.locator("body").innerText();
    const links = await page
      .locator("#files .sd-files a")
      .evaluateAll((all) => all.map((a) => a.href));
    check(
      `${width}: the page does not say that GitHub was not reached`,
      !/couldn.t reach GitHub|Not in this release/i.test(text)
    );
    check(
      `${width}: every file is on the page`,
      links.length === ADDRESSES.length &&
        links.every((url) => url.includes("/releases/download/v")),
      `${links.length} of ${ADDRESSES.length}`
    );
    await page.screenshot({ path: join(OUT, `download-refused-${width}.png`) });
    await page.goto(`${SITE}/download`);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(OUT, `download-top-${width}.png`) });
    await page.close();
  }
  await browser.close();
  await Promise.all(
    ADDRESSES.map(async (address) => {
      const answer = await fetch(`${SITE}/download/${address}`, {
        redirect: "manual",
      });
      const file = answer.headers.get("location") ?? "";
      const there = file.startsWith("https://")
        ? (await fetch(file, { method: "HEAD" })).status
        : 0;
      check(
        `/download/${address} leads to a file that exists`,
        there === 200,
        `${answer.status} ${file.split("/").pop()} ${there}`
      );
    })
  );
} finally {
  server.kill();
}
process.exit(failed > 0 ? 1 : 0);
