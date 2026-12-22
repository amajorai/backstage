// Measures the live site the way PageSpeed Insights does: Lighthouse's own
// mid-range phone (slow 4G, a 4 times slower processor), several cold loads of
// each page, the middle one reported. Then it presses the parts every page has
// (the menu, the light switch, the Download button) and reports the slowest
// answer, and times each server route a few times from this runner.
//
// Run by .github/workflows/site-speed.yml, which installs lighthouse and
// puppeteer-core next to a copy of this file. Reads only; changes nothing.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import lighthouse, { startFlow } from "lighthouse";
import puppeteer from "puppeteer-core";

const SITE = (process.env.SITE_URL || "https://backstage.amajor.ai").replace(
  /\/+$/,
  ""
);
const RUNS = Number(process.env.RUNS || 3);
const ROUTE_RUNS = 4;
const OUT = "reports";

// The pages a visitor opens, and what a tap test presses on each. A selector
// that is not on the page is skipped and named in the log.
const PAGES = [
  {
    name: "Home",
    url: `${SITE}/`,
    taps: [".bh-nav-icon", ".bh-nav-menu-btn", "Escape", ".bh-nav-cta"],
  },
  {
    name: "Download",
    url: `${SITE}/download`,
    taps: [".bh-nav-icon", ".bh-nav-menu-btn", "Escape"],
  },
  {
    name: "Sign in",
    url: `${SITE}/login`,
    taps: [".bh-nav-icon", ".bh-nav-menu-btn", "Escape"],
  },
  { name: "Brand kit", url: `${SITE}/brand`, taps: [] },
  { name: "Docs", url: "https://docs-backstage.amajor.ai/docs", taps: [] },
  { name: "Live demo app", url: `${SITE}/demo/index.html`, taps: [] },
];

// Read-only routes, called signed out.
const ROUTES = [
  `${SITE}/`,
  `${SITE}/download`,
  `${SITE}/login`,
  `${SITE}/dashboard`,
  `${SITE}/api/auth/get-session`,
  `${SITE}/api/polar/ownership`,
];

const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const kb = (bytes) => `${Math.round((bytes ?? 0) / 1024)} KB`;
const seconds = (ms) => (ms === undefined ? "-" : `${(ms / 1000).toFixed(2)} s`);

const lines = [];
const print = (line = "") => {
  lines.push(line);
  console.log(line);
};

const launch = () =>
  puppeteer.launch({
    executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });

/** One cold load in a fresh browser: the numbers the table needs. */
async function load(page, run) {
  const browser = await launch();
  try {
    const result = await lighthouse(
      page.url,
      {
        port: Number(new URL(browser.wsEndpoint()).port),
        logLevel: "error",
        output: "json",
        onlyCategories: ["performance"],
      },
      undefined
    );
    const { lhr } = result;
    const slug = page.name.toLowerCase().replaceAll(" ", "-");
    writeFileSync(`${OUT}/${slug}-${run}.json`, JSON.stringify(lhr));
    if (lhr.runtimeError) {
      throw new Error(lhr.runtimeError.message);
    }
    const bytes = {};
    for (const item of lhr.audits["resource-summary"]?.details?.items ?? []) {
      bytes[item.resourceType] = item.transferSize;
    }
    const requests = lhr.audits["network-requests"]?.details?.items ?? [];
    if (!Object.keys(bytes).length) {
      for (const request of requests) {
        const type = (request.resourceType ?? "other").toLowerCase();
        bytes[type] = (bytes[type] ?? 0) + request.transferSize;
        bytes.total = (bytes.total ?? 0) + request.transferSize;
      }
    }
    const value = (id) => lhr.audits[id]?.numericValue;
    return {
      bytes,
      cls: value("cumulative-layout-shift") ?? 0,
      fcp: value("first-contentful-paint"),
      lcp: value("largest-contentful-paint"),
      score: Math.round((lhr.categories.performance.score ?? 0) * 100),
      tbt: value("total-blocking-time"),
    };
  } finally {
    await browser.close();
  }
}

/** The slowest answer to a tap, in ms, on the same slowed-down phone. */
async function tap(page) {
  const browser = await launch();
  try {
    const tab = await browser.newPage();
    const flow = await startFlow(tab, { flags: { logLevel: "error" } });
    await flow.navigate(page.url);
    await flow.startTimespan();
    for (const target of page.taps) {
      if (target === "Escape") {
        await tab.keyboard.press("Escape");
      } else {
        const element = await tab.$(target);
        if (element) {
          await element.tap();
        } else {
          console.log(`${page.name}: no ${target} to press`);
        }
      }
      await pause(1500);
    }
    await flow.endTimespan();
    const { steps } = await flow.createFlowResult();
    const { audits } = steps.at(-1).lhr;
    return {
      cls: audits["cumulative-layout-shift"]?.numericValue,
      inp: audits["interaction-to-next-paint"]?.numericValue,
    };
  } finally {
    await browser.close();
  }
}

mkdirSync(OUT, { recursive: true });

print(`## Site speed, ${new Date().toISOString().slice(0, 16)}Z`);
print();
print(`Lighthouse mobile, middle of ${RUNS} cold loads.`);
print();
print(
  "| Page | Score | FCP | LCP (range) | CLS | TBT | Slowest tap (INP) | JS | CSS | Fonts | Images | Total |"
);
print("|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const page of PAGES) {
  const runs = [];
  for (let run = 1; run <= RUNS; run += 1) {
    try {
      runs.push(await load(page, run));
    } catch (error) {
      console.log(`${page.name}, load ${run}: ${error.message}`);
    }
  }
  if (!runs.length) {
    print(`| ${page.name} | not measured |||||||||||`);
    continue;
  }
  runs.sort((a, b) => a.lcp - b.lcp);
  const middle = runs[Math.floor((runs.length - 1) / 2)];
  let pressed = {};
  if (page.taps.length) {
    try {
      pressed = await tap(page);
    } catch (error) {
      console.log(`${page.name}, taps: ${error.message}`);
    }
  }
  const { bytes } = middle;
  print(
    `| ${[
      page.name,
      middle.score,
      seconds(middle.fcp),
      `${seconds(middle.lcp)} (${seconds(runs[0].lcp)} to ${seconds(runs.at(-1).lcp)})`,
      middle.cls.toFixed(3),
      `${Math.round(middle.tbt ?? 0)} ms`,
      pressed.inp === undefined ? "-" : `${Math.round(pressed.inp)} ms`,
      kb(bytes.script),
      kb(bytes.stylesheet),
      kb(bytes.font),
      kb(bytes.image),
      kb(bytes.total),
    ].join(" | ")} |`
  );
}

print();
print(
  `Server answer (time to first byte), ${ROUTE_RUNS} calls each from a GitHub runner, first call apart.`
);
print();
print("| Route | Status | First | Middle of the rest |");
print("|---|---|---|---|");
for (const url of ROUTES) {
  const times = [];
  let status = "-";
  for (let call = 0; call < ROUTE_RUNS; call += 1) {
    const start = performance.now();
    try {
      const response = await fetch(url, { redirect: "manual" });
      times.push(performance.now() - start);
      status = response.status;
      await response.arrayBuffer();
    } catch (error) {
      console.log(`${url}: ${error.message}`);
    }
    await pause(300);
  }
  const [first, ...rest] = times;
  rest.sort((a, b) => a - b);
  const middle = rest[Math.floor((rest.length - 1) / 2)];
  const ms = (time) => (time === undefined ? "-" : `${Math.round(time)} ms`);
  print(
    `| ${new URL(url).pathname} | ${status} | ${ms(first)} | ${ms(middle)} |`
  );
}

writeFileSync(`${OUT}/summary.md`, `${lines.join("\n")}\n`);
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
}
