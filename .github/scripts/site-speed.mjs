// Measures the live site the way PageSpeed Insights does: Lighthouse's own
// mid-range phone (slow 4G, a 4 times slower processor), several cold loads of
// each page, the middle one reported. That number is an estimate: Lighthouse
// loads the page fast and works out what the phone would have needed. So each
// page is also loaded with the connection and the processor really slowed down,
// and the moment its main text appeared is noted. Then it presses the parts every page has
// (the menu, the light switch, the Download button) and reports the slowest
// answer, keeps pictures of the pages, and times each server route a few times from this runner.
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

/**
 * One cold load in a fresh browser: the numbers the table needs. `slowed`
 * really slows the connection and the processor down, instead of working out
 * afterwards what a slow phone would have needed.
 */
async function load(page, run, slug, slowed = false) {
  const browser = await launch();
  try {
    const result = await lighthouse(
      page.url,
      {
        port: Number(new URL(browser.wsEndpoint()).port),
        logLevel: "error",
        output: "json",
        onlyCategories: ["performance"],
        throttlingMethod: slowed ? "devtools" : "simulate",
      },
      undefined
    );
    const { lhr } = result;
    const file = `${slug}-${slowed ? "slowed-" : ""}${run}`;
    writeFileSync(`${OUT}/${file}.json`, JSON.stringify(lhr));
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

/** `RUNS` cold loads, the fastest first. A load that fails is named in the log. */
async function loads(page, slug, slowed) {
  const runs = [];
  for (let run = 1; run <= RUNS; run += 1) {
    try {
      runs.push(await load(page, run, slug, slowed));
    } catch (error) {
      console.log(`${page.name}, load ${run}: ${error.message}`);
    }
  }
  return runs.sort((a, b) => a.lcp - b.lcp);
}

const middleOf = (runs) => runs[Math.floor((runs.length - 1) / 2)];

/** The answer to each tap, in ms, on the same slowed-down phone. */
async function tap(page, slug) {
  const browser = await launch();
  try {
    const tab = await browser.newPage();
    const flow = await startFlow(tab, { flags: { logLevel: "error" } });
    await flow.navigate(page.url);
    await pause(1000);
    const pressed = [];
    for (const target of page.taps) {
      if (!(target === "Escape" || (await tab.$(target)))) {
        console.log(`${page.name}: no ${target} to press`);
        continue;
      }
      await flow.startTimespan({ name: target });
      // Looked up again: the page may have drawn the part anew by now.
      if (target === "Escape") {
        await tab.keyboard.press("Escape");
      } else {
        await tab.tap(target);
      }
      await pause(1500);
      await flow.endTimespan();
      pressed.push(target);
    }
    const { steps } = await flow.createFlowResult();
    writeFileSync(`${OUT}/${slug}-taps.json`, JSON.stringify(steps));
    const answers = steps
      .slice(1)
      .map(
        ({ lhr }) => lhr.audits["interaction-to-next-paint"]?.numericValue
      );
    for (const [index, target] of pressed.entries()) {
      console.log(`${page.name}, ${target}: ${answers[index] ?? "-"} ms`);
    }
    const known = answers.filter((answer) => answer !== undefined);
    return { inp: known.length ? Math.max(...known) : undefined };
  } finally {
    await browser.close();
  }
}

/**
 * What a visitor sees right after a jump down the page, with no time for it to
 * settle, and after opening a link to a section. The place is in the file's
 * name, so each picture can be laid over the picture of the whole page.
 */
async function sights(browser, page, view, file) {
  const tab = await browser.newPage();
  await tab.setViewport(view);
  await tab.emulateMediaFeatures([
    { name: "prefers-color-scheme", value: "dark" },
    { name: "prefers-reduced-motion", value: "reduce" },
  ]);
  for (const part of ["design", "pricing"]) {
    await tab.goto("about:blank");
    await tab.goto(`${page.url}#${part}`, { waitUntil: "load" });
    await pause(1500);
    const [y, top] = await tab.evaluate(
      (id) => [
        Math.round(window.scrollY),
        Math.round(document.getElementById(id).getBoundingClientRect().top),
      ],
      part
    );
    console.log(`Home on a ${view.name}: #${part} lands ${top}px from the top`);
    await tab.screenshot({ path: `${file}-link-${part}-${y}.png` });
  }
  await tab.goto("about:blank");
  await tab.goto(page.url, { waitUntil: "load" });
  await pause(3000);
  const heights = await tab.$$eval("main > div > *", (sections) =>
    sections.map((section) => Math.round(section.offsetHeight))
  );
  console.log(`Home, sections on a ${view.name}: ${heights.join(", ")}`);
  // Down to the fine print, away, and Back.
  const place = () =>
    tab.$eval("#promises", (section) =>
      Math.round(section.getBoundingClientRect().top)
    );
  await tab.$eval("#promises", (section) =>
    section.scrollIntoView({ behavior: "instant" })
  );
  await pause(500);
  const left = await place();
  await tab.goto(`${page.url}download`, { waitUntil: "load" });
  await tab.goBack({ waitUntil: "load" });
  await pause(1500);
  console.log(
    `Home on a ${view.name}: left at ${left}px, Back at ${await place()}px`
  );
  for (const part of [0.9, 0.3, 0.7, 0.5]) {
    const y = await tab.evaluate((share) => {
      const top = Math.round(document.body.scrollHeight * share);
      window.scrollTo({ top, behavior: "instant" });
      return Math.round(window.scrollY);
    }, part);
    await tab.screenshot({ path: `${file}-jump-${y}.png` });
  }
  await tab.close();
}

/**
 * Pictures of a page on a phone and on a computer, dark and light, so a
 * change made for speed can be compared with how the page looked before.
 * Motion is off, so two pictures of the same page are the same.
 */
async function picture(page, slug) {
  const browser = await launch();
  try {
    for (const view of [
      {
        name: "phone",
        width: 390,
        height: 844,
        isMobile: true,
        hasTouch: true,
      },
      { name: "computer", width: 1280, height: 800 },
    ]) {
      for (const theme of ["dark", "light"]) {
        const tab = await browser.newPage();
        await tab.setViewport(view);
        await tab.emulateMediaFeatures([
          { name: "prefers-color-scheme", value: theme },
          { name: "prefers-reduced-motion", value: "reduce" },
        ]);
        await tab.goto(page.url, { waitUntil: "load" });
        // Down the page and back, so what loads on sight has loaded.
        await tab.evaluate(async () => {
          const step = window.innerHeight;
          for (let y = 0; y < document.body.scrollHeight; y += step) {
            window.scrollTo(0, y);
            await new Promise((done) => setTimeout(done, 120));
          }
          window.scrollTo(0, 0);
          await document.fonts.ready;
        });
        await pause(1500);
        const file = `${OUT}/${slug}-${view.name}-${theme}`;
        if (page.name === "Home" && theme === "dark") {
          await sights(browser, page, view, file);
        }
        // The home page leaves sections far from the screen undrawn
        // (later.css), and a picture of a whole page does not move the screen.
        await tab.addStyleTag({
          content: "main * { content-visibility: visible !important; }",
        });
        await pause(500);
        await tab.screenshot({ path: `${file}.png`, fullPage: true });
        if (view.isMobile && theme === "dark" && page.taps.length) {
          for (const [part, target] of [
            ["menu", ".bh-nav-menu-btn"],
            ["download", ".bh-nav-cta"],
          ]) {
            const element = await tab.$(target);
            if (element) {
              await element.tap();
              await pause(1500);
              await tab.screenshot({ path: `${file}-${part}.png` });
              await tab.keyboard.press("Escape");
              await pause(800);
            }
          }
        }
        await tab.close();
      }
    }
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
const slowedRows = [];
for (const page of PAGES) {
  const slug = page.name.toLowerCase().replaceAll(" ", "-");
  const runs = await loads(page, slug, false);
  if (!runs.length) {
    print(`| ${page.name} | not measured |||||||||||`);
    continue;
  }
  const middle = middleOf(runs);
  const slow = await loads(page, slug, true);
  if (slow.length) {
    const { fcp, lcp } = middleOf(slow);
    slowedRows.push(
      `| ${page.name} | ${seconds(fcp)} | ${seconds(lcp)} (${seconds(slow[0].lcp)} to ${seconds(slow.at(-1).lcp)}) |`
    );
  }
  let pressed = {};
  if (page.taps.length) {
    try {
      pressed = await tap(page, slug);
    } catch (error) {
      console.log(`${page.name}, taps: ${error.message}`);
    }
  }
  if (page.name !== "Live demo app") {
    try {
      await picture(page, slug);
    } catch (error) {
      console.log(`${page.name}, pictures: ${error.message}`);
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
  `The same phone with the connection and the processor really slowed down, middle of ${RUNS} cold loads.`
);
print();
print("| Page | First text or picture | Main text (range) |");
print("|---|---|---|");
for (const row of slowedRows) {
  print(row);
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
