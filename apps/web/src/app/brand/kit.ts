// The floors are picked so no shoe or body is lost against its own colour.
// What is in the brand kit, and where each file lives under /public/brand.
// The files are built outside the repo from the same drawings as the site, so
// when the logo or the cast changes, rebuild them and update the note below.

const BASE = "/brand";

/** The whole kit in one archive. */
export const KIT = {
  href: `${BASE}/backstage-brand-kit.zip`,
  note: "19 files, 0.3 MB",
} as const;

export const CONTACT = "hello@amajor.ai";

export type KitFile = readonly [label: string, href: string];

export const MARK = {
  src: `${BASE}/logo/backstage-mark.svg`,
  files: [
    ["SVG", `${BASE}/logo/backstage-mark.svg`],
    ["PNG 1024", `${BASE}/logo/backstage-mark-1024.png`],
    ["PNG 256", `${BASE}/logo/backstage-mark-256.png`],
  ],
} as const;

export const MARK_SQUARE = {
  src: `${BASE}/logo/backstage-mark-square.svg`,
  files: [["SVG", `${BASE}/logo/backstage-mark-square.svg`]],
} as const;

export const MARK_SMALL = {
  src: `${BASE}/logo/backstage-mark-small.svg`,
  files: [["SVG", `${BASE}/logo/backstage-mark-small.svg`]],
} as const;

export const LOCKUPS = [
  {
    on: "light",
    title: "On light",
    src: `${BASE}/lockup/backstage-logo-on-light.svg`,
    files: [
      ["SVG", `${BASE}/lockup/backstage-logo-on-light.svg`],
      ["PNG", `${BASE}/lockup/backstage-logo-on-light.png`],
    ],
  },
  {
    on: "dark",
    title: "On dark",
    src: `${BASE}/lockup/backstage-logo-on-dark.svg`,
    files: [
      ["SVG", `${BASE}/lockup/backstage-logo-on-dark.svg`],
      ["PNG", `${BASE}/lockup/backstage-logo-on-dark.png`],
    ],
  },
] as const;

export const CAST = [
  {
    name: "rec",
    title: "Rec",
    part: "The record button, waving. Rec stands for screen recording.",
    floor: "var(--c-blue)",
  },
  {
    name: "clip",
    title: "Clip",
    part: "A clapperboard, ready to call the take. Clip stands for the video editor.",
    floor: "var(--c-pink)",
  },
  {
    name: "frame",
    title: "Frame",
    part: "A picture frame with the sun in the corner. Frame stands for thumbnails and design.",
    floor: "var(--c-orange)",
  },
  {
    name: "bot",
    title: "Bot",
    part: "A cloud with an antenna. Bot stands for the AI agents that can drive the app.",
    floor: "var(--c-yellow)",
  },
] as const;

export const castFiles = (name: string): KitFile[] => [
  ["SVG", `${BASE}/cast/backstage-${name}.svg`],
  ["PNG", `${BASE}/cast/backstage-${name}.png`],
];

/** The four colours of the logo itself. */
export const MAIN_COLOURS = [
  ["Red", "#FF5A47", "The record light on top of the b"],
  ["Cream", "#FBF6EC", "The b itself"],
  ["Ink", "#1C1A1A", "The tile and all text"],
  ["Paper", "#FDFCFA", "Light backgrounds"],
] as const;

/** The rest of the cast's colours. */
export const CAST_COLOURS = [
  ["Yellow", "#FFC83D"],
  ["Orange", "#FF9A3D"],
  ["Green", "#2FC27F"],
  ["Blue", "#4F9DFF"],
  ["Violet", "#8D74FF"],
  ["Pink", "#FF8FC6"],
  ["Teal", "#1FC2B0"],
] as const;

export const TYPEFACES = [
  {
    use: "Headlines",
    name: "Bricolage Grotesque",
    by: "Mathieu Triay",
    url: "https://fonts.google.com/specimen/Bricolage+Grotesque",
    sample: "Agentic video and image editing",
    face: "display",
  },
  {
    use: "Text",
    name: "Instrument Sans",
    by: "Rodrigo Fuenzalida",
    url: "https://fonts.google.com/specimen/Instrument+Sans",
    sample:
      "Record your screen, edit the video and design the thumbnail on your own desktop.",
    face: "body",
  },
] as const;
