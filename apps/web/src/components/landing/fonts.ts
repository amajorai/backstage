import { Instrument_Sans } from "next/font/google";
import { preload } from "react-dom";
import "./fonts.css";

const body = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-bs-body",
  display: "swap",
});

/** Class names that load the Backstage typefaces as CSS variables. */
export const stageFonts = `bs-display-font ${body.variable}`;

/**
 * Fetches the headline's font along with the page, so the first headline is
 * drawn in it. The font is Bricolage Grotesque, a grotesk with some
 * character, set large and tight (fonts.css).
 */
export function preloadHeadlineFont() {
  preload("/fonts/bricolage-headline-1.woff2", {
    as: "font",
    crossOrigin: "anonymous",
    type: "font/woff2",
  });
}
