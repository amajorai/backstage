// Opens each page in a browser set to two time zones, on a desktop and a phone
// screen, and checks every <time datetime> on it: the day shown must be the
// day in the reader's zone (or in the saved choice, when STORAGE gives one),
// and the text must never change after the first frame. Reads only.
//
// Run by .github/workflows/time-zones.yml.

import { appendFileSync, mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";

const ZONES = ["Pacific/Kiritimati", "Pacific/Pago_Pago"];
const SCREENS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844, isMobile: true, hasTouch: true },
};
const PAGES = process.env.PAGES.split(/\s+/).filter(Boolean);
const [key, choice] = (process.env.STORAGE || "").split("=");
const OUT = "pictures";
mkdirSync(OUT, { recursive: true });

const dayIn = (iso, timeZone) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", timeZone });

// Keeps every text a <time> had in any frame, so a flash of another date shows.
const watch = (storageKey, storageValue) => {
  if (storageKey) {
    localStorage.setItem(storageKey, storageValue);
  }
  window.seenTimes = new Map();
  const look = () => {
    for (const time of document.querySelectorAll("time[datetime]")) {
      const seen = window.seenTimes.get(time) ?? new Set();
      seen.add(time.textContent.trim());
      window.seenTimes.set(time, seen);
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
};

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  args: ["--no-sandbox"],
});

const check = async (url, zone, screen) => {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(SCREENS[screen]);
  await page.emulateTimezone(zone);
  await page.evaluateOnNewDocument(watch, key, choice);
  await page.goto(url, { waitUntil: "load", timeout: 45_000 });
  await new Promise((done) => setTimeout(done, 2500));
  const times = await page.evaluate(() =>
    [...window.seenTimes]
      .filter(([time]) => time.isConnected)
      .map(([time, seen]) => ({
        iso: time.dateTime,
        seen: [...seen],
        text: time.textContent.trim(),
      }))
  );
  const first = await page.$("time[datetime]");
  await first?.evaluate((time) => time.scrollIntoView({ block: "center" }));
  const name = `${new URL(url).hostname}${new URL(url).pathname}`.replace(
    /[^a-z0-9]+/gi,
    "-"
  );
  await page.screenshot({
    path: `${OUT}/${name}-${screen}-${zone.split("/")[1]}.png`,
  });
  await context.close();
  const expected = choice || zone;
  // A page without a single date would pass by showing nothing.
  const rows = times.length ? times : [{ iso: "", seen: [], text: "no dates" }];
  return rows.map(({ iso, seen, text }) => {
    const day = iso && dayIn(iso, expected);
    const right = Boolean(iso) && new RegExp(`\\b${day}\\b`).test(text);
    const steady = seen.length === 1;
    return { url, zone, screen, iso, text, seen, ok: right && steady };
  });
};

const jobs = PAGES.flatMap((url) =>
  ZONES.flatMap((zone) =>
    Object.keys(SCREENS).map((screen) => check(url, zone, screen))
  )
);
const results = (await Promise.all(jobs)).flat();
await browser.close();

const lines = [
  "| Page | Browser zone | Screen | Moment | Shown | Texts seen | Result |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  ...results.map(
    (r) =>
      `| ${r.url} | ${r.zone} | ${r.screen} | ${r.iso} | ${r.text} | ${r.seen.join(" / ")} | ${r.ok ? "right" : "WRONG"} |`
  ),
];
if (choice) {
  lines.unshift(`Saved choice: ${choice}`, "");
}
console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
}
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
