// The title designs that ship with Backstage. They are always offered beside
// the user's own title presets (which live in `presets.json`), so they can
// never be deleted or lost.

import type { TitleStyle } from "@/studio/presets/title-style";

export interface BuiltInTitle {
  id: string;
  name: string;
  look: TitleStyle;
}

const PLAIN = {
  italic: false,
  letterSpacing: 0,
  strokeColor: "#000000",
  strokeWidth: 0,
  accentColor: null,
  backdrop: null,
} as const;

export const BUILT_IN_TITLES: readonly BuiltInTitle[] = [
  {
    id: "headline",
    name: "Headline",
    look: {
      sample: "Big headline\nA short line under it",
      style: {
        ...PLAIN,
        fontFamily: "Montserrat",
        fontSize: 0.12,
        fontWeight: 800,
        color: "#ffffff",
        align: "center",
        lineHeight: 1.15,
        letterSpacing: -0.01,
        background: null,
        shadow: true,
        subline: { scale: 0.36, color: "#f1f5f9", fontWeight: 500 },
      },
      x: 0.5,
      y: 0.5,
      scale: 1,
      animationIn: { type: "pop", durationMs: 500 },
      animationOut: { type: "fade", durationMs: 300 },
    },
  },
  {
    id: "lower-third",
    name: "Lower third",
    look: {
      sample: "Alex Morgan\nProduct designer",
      style: {
        ...PLAIN,
        fontFamily: "Inter",
        fontSize: 0.05,
        fontWeight: 700,
        color: "#ffffff",
        align: "left",
        lineHeight: 1.3,
        background: {
          color: "#0f172a",
          opacity: 0.88,
          padding: 0.55,
          radius: 0.18,
        },
        shadow: false,
        subline: { scale: 0.68, color: "#cbd5e1", fontWeight: 500 },
        accentColor: "#e11d48",
      },
      x: 0.06,
      y: 0.8,
      scale: 1,
      animationIn: { type: "slide-right", durationMs: 450 },
      animationOut: { type: "fade", durationMs: 300 },
    },
  },
  {
    id: "subtitle-bar",
    name: "Subtitle bar",
    look: {
      sample: "A short line of subtitle text",
      style: {
        ...PLAIN,
        fontFamily: "Inter",
        fontSize: 0.042,
        fontWeight: 500,
        color: "#ffffff",
        align: "center",
        lineHeight: 1.25,
        background: {
          color: "#000000",
          opacity: 0.72,
          padding: 0.35,
          radius: 0.12,
        },
        shadow: false,
        subline: null,
      },
      x: 0.5,
      y: 0.9,
      scale: 1,
      animationIn: { type: "fade", durationMs: 200 },
      animationOut: { type: "fade", durationMs: 200 },
    },
  },
  {
    id: "end-card",
    name: "End card",
    look: {
      sample: "Thanks for watching\nSee you in the next one",
      style: {
        ...PLAIN,
        fontFamily: "Playfair Display",
        fontSize: 0.1,
        fontWeight: 700,
        color: "#ffffff",
        align: "center",
        lineHeight: 1.3,
        background: null,
        shadow: false,
        subline: { scale: 0.42, color: "#e2e8f0", fontWeight: 400 },
        backdrop: { color: "#0b0b0f", opacity: 0.78 },
      },
      x: 0.5,
      y: 0.5,
      scale: 1,
      animationIn: { type: "zoom-out", durationMs: 700 },
      animationOut: { type: "fade", durationMs: 400 },
    },
  },
];

/** The look a plain "Add title" uses: the headline. */
export const DEFAULT_TITLE_LOOK: TitleStyle = BUILT_IN_TITLES[0].look;
