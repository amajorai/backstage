import { Barlow_Condensed, Fraunces, Instrument_Sans } from "next/font/google";

const display = Fraunces({
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["SOFT", "WONK", "opsz"],
  variable: "--font-bs-display",
  display: "swap",
});

const label = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-bs-label",
  display: "swap",
});

const body = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-bs-body",
  display: "swap",
});

/** Class names that load the three Backstage typefaces as CSS variables. */
export const stageFonts = `${display.variable} ${label.variable} ${body.variable}`;
