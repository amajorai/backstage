/**
 * Every colour, font and size the Backstage emails use, in one place. The
 * values come from the website (apps/web/src/components/landing/site/tokens.css
 * and the brand kit): warm ink on paper, soft fills instead of hard borders,
 * and the cast's colours for the one playful strip under the logo.
 *
 * Inline styles carry the light theme, because every mail client reads them.
 * The dark theme is a stylesheet in the head (`emailCss`) that overrides the
 * same elements by class, for the clients that honour prefers-color-scheme.
 */

export const SITE_URL = "https://backstage.amajor.ai";

/** The app icon, white mark on its black tile, so it reads on light and dark. */
export const LOGO_URL = `${SITE_URL}/brand/logo/backstage-icon-256.png`;

export const light = {
  page: "#f4f2ee",
  card: "#fdfcfa",
  heading: "#1c1a1a",
  text: "#2f2c2b",
  muted: "#6e6a66",
  footer: "#6e6a66",
  box: "#f1ede6",
  boxBorder: "#e6e0d6",
  link: "#b7311d",
  button: "#1c1a1a",
  buttonText: "#fdfcfa",
} as const;

export const dark = {
  page: "#0d0d0e",
  card: "#19191b",
  heading: "#f4f3f0",
  text: "#dedbd5",
  muted: "#aaa6a0",
  footer: "#8f8b85",
  box: "#242427",
  boxBorder: "#313136",
  link: "#ff7a5e",
  button: "#f4f3f0",
  buttonText: "#151414",
} as const;

/** The cast: Rec, Clip, Frame, Bot and friends, left to right. */
export const castColours = [
  "#ff5a47",
  "#ff9a3d",
  "#ffc83d",
  "#2fc27f",
  "#1fc2b0",
  "#4f9dff",
  "#8d74ff",
  "#ff8fc6",
] as const;

const SYSTEM_SANS =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export const fonts = {
  /** Headlines on the site: Bricolage Grotesque, set large and tight. */
  display: `'Bricolage Grotesque', 'Instrument Sans', ${SYSTEM_SANS}`,
  /** Body text on the site: Instrument Sans. */
  body: `'Instrument Sans', ${SYSTEM_SANS}`,
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
} as const;

/** Apple Mail and iOS Mail load these; Gmail and Outlook use the fallbacks. */
export const FONTS_STYLESHEET =
  "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700&family=Instrument+Sans:wght@400;600&display=swap";

const darkRules = `
  .bs-page { background-color: ${dark.page} !important; }
  .bs-card { background-color: ${dark.card} !important; }
  .bs-heading, .bs-brand { color: ${dark.heading} !important; }
  .bs-text { color: ${dark.text} !important; }
  .bs-muted { color: ${dark.muted} !important; }
  .bs-footer { color: ${dark.footer} !important; }
  .bs-footer-link { color: ${dark.text} !important; }
  .bs-box { background-color: ${dark.box} !important; border-color: ${dark.boxBorder} !important; }
  .bs-link { color: ${dark.link} !important; }
  .bs-button { background-color: ${dark.button} !important; color: ${dark.buttonText} !important; }`;

/** Outlook.com marks the elements it recolours with data-ogsc and data-ogsb. */
const outlookRules = darkRules
  .split("\n")
  .filter((line) => line.trim())
  .map((line) => {
    const selector = line.slice(0, line.indexOf("{")).trim();
    const body = line.slice(line.indexOf("{"));
    const scoped = selector
      .split(",")
      .map((part) =>
        body.includes("background")
          ? `[data-ogsb] ${part.trim()}`
          : `[data-ogsc] ${part.trim()}`
      )
      .join(", ");
    return `  ${scoped} ${body}`;
  })
  .join("\n");

export const emailCss = `
:root { color-scheme: light dark; supported-color-schemes: light dark; }
body { background-color: ${light.page}; }
@media (prefers-color-scheme: dark) {${darkRules}
}
${outlookRules}
@media only screen and (max-width: 600px) {
  .bs-outer { padding: 16px 10px 8px !important; }
  .bs-card-inner { padding: 28px 22px 26px !important; }
  .bs-heading { font-size: 26px !important; line-height: 32px !important; }
  .bs-footer-wrap { padding: 14px 14px 24px !important; }
}
`;
