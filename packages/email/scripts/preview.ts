/**
 * Renders every email with realistic sample values and saves, for each one:
 * the HTML, the plain text, and screenshots at desktop (600px) and phone
 * (375px) width in light and dark.
 *
 *   bun run preview [--out <dir>]
 *
 * Screenshots need Playwright's Chromium. CHROMIUM_PATH points at another
 * Chromium build when the matching one is not installed. One browser, one page
 * at a time, closed at the end: the machines this runs on are short on memory.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import {
  type RenderedEmail,
  renderDownloadLinkEmail,
  renderResetPasswordEmail,
  renderVerifyEmail,
} from "../src/render";
import { dark } from "../src/theme";

const outIndex = process.argv.indexOf("--out");
const outDir = resolve(
  outIndex > -1 ? (process.argv[outIndex + 1] ?? "preview-out") : "preview-out"
);

const samples: [string, Promise<RenderedEmail>][] = [
  [
    "download-link",
    renderDownloadLinkEmail({
      downloadUrl: "https://backstage.amajor.ai/download",
      name: "Jia Wei",
      releasesUrl: "https://github.com/amajorai/backstage/releases/latest",
    }),
  ],
  [
    "verify-email",
    renderVerifyEmail({
      expiresInSeconds: 3600,
      name: "Jia Wei",
      url: "https://backstage.amajor.ai/api/auth/verify-email?token=eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6Im93bmVyQGV4YW1wbGUuY29tIn0.k3Yd8wZ2&callbackURL=%2Fdashboard",
    }),
  ],
  [
    "reset-password",
    renderResetPasswordEmail({
      expiresInSeconds: 1800,
      name: "Jia Wei",
      url: "https://backstage.amajor.ai/api/auth/reset-password/k3Yd8wZ2pQ7rT1vX5nB9mC4f?callbackURL=https%3A%2F%2Fbackstage.amajor.ai%2Freset-password%2Fopen",
    }),
  ],
];

const widths = [
  ["desktop", 600],
  ["phone", 375],
] as const;
const schemes = ["light", "dark"] as const;

/** "rgb(25, 25, 27)" for "#19191b", as getComputedStyle reports it. */
function rgb(hex: string): string {
  const channels = [1, 3, 5].map((at) =>
    Number.parseInt(hex.slice(at, at + 2), 16)
  );
  return `rgb(${channels.join(", ")})`;
}

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
const problems: string[] = [];
try {
  for (const [name, pending] of samples) {
    const email = await pending;
    await writeFile(join(outDir, `${name}.html`), email.html);
    await writeFile(
      join(outDir, `${name}.txt`),
      `Subject: ${email.subject}\n\n${email.text}\n`
    );
    for (const [device, width] of widths) {
      for (const colorScheme of schemes) {
        const page = await browser.newPage({
          colorScheme,
          deviceScaleFactor: 2,
          viewport: { width, height: 800 },
        });
        try {
          await page.setContent(email.html, { waitUntil: "load" });
          const card = await page.evaluate(() => {
            const el = document.querySelector(".bs-card");
            return el ? getComputedStyle(el).backgroundColor : "";
          });
          if (colorScheme === "dark" && card !== rgb(dark.card)) {
            problems.push(`${name} ${device}: dark card is ${card}`);
          }
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth
          );
          if (overflow) {
            problems.push(`${name} ${device} ${colorScheme}: scrolls sideways`);
          }
          const file = join(outDir, `${name}-${device}-${colorScheme}.png`);
          await page.screenshot({ fullPage: true, path: file });
          console.log(`saved ${file}`);
        } finally {
          await page.close();
        }
      }
    }
  }
} finally {
  await browser.close();
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`All previews in ${outDir}`);
