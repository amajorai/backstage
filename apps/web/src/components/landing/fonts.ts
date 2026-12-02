import { Bricolage_Grotesque, Instrument_Sans } from "next/font/google";

// Headlines: a grotesk with some character, set large and tight.
const display = Bricolage_Grotesque({
  subsets: ["latin"],
  axes: ["opsz", "wdth"],
  variable: "--font-bs-display",
  display: "swap",
});

const body = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-bs-body",
  display: "swap",
});

/** Class names that load the Backstage typefaces as CSS variables. */
export const stageFonts = `${display.variable} ${body.variable}`;
