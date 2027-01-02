import type { Billing } from "@/components/landing/site/house-notes";

// Third-party notices. Licenses are the `license` fields of each package's
// own package.json (or its LICENSE file where the field points to it).

export interface Lead {
  by: string;
  license: { name: string; url: string };
  links: { label: string; url: string }[];
  name: string;
  /** Anything the license asks us to say. */
  note?: string;
  /** What it does in Backstage. */
  part: string;
  role: string;
  slug: string;
}

/** The leads: the models and the model runtime the local AI is built on. */
export const LEADS: Lead[] = [
  {
    slug: "parakeet",
    role: "Transcription",
    name: "NVIDIA Parakeet TDT 0.6B v3",
    by: "NVIDIA",
    part: "Turns speech into text, with a time on every word, in 25 languages.",
    note: "Backstage runs the ONNX conversion by ysdede, as published.",
    license: {
      name: "CC BY 4.0",
      url: "https://creativecommons.org/licenses/by/4.0/",
    },
    links: [
      {
        label: "Model card",
        url: "https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3",
      },
      {
        label: "ONNX files",
        url: "https://huggingface.co/ysdede/parakeet-tdt-0.6b-v3-onnx",
      },
    ],
  },
  {
    slug: "parakeet-js",
    role: "Runs Parakeet",
    name: "parakeet.js",
    by: "Yunus Seyhan Dede",
    part: "Runs Parakeet on your machine, on the graphics card when it can.",
    license: { name: "MIT", url: "https://github.com/ysdede/parakeet.js" },
    links: [{ label: "Source", url: "https://github.com/ysdede/parakeet.js" }],
  },
  {
    slug: "silero-vad",
    role: "Silence detection",
    name: "Silero VAD",
    by: "Silero Team",
    part: "Finds the silences to cut. Works in any language.",
    license: { name: "MIT", url: "https://github.com/snakers4/silero-vad" },
    links: [{ label: "Source", url: "https://github.com/snakers4/silero-vad" }],
  },
  {
    slug: "pp-ocr",
    role: "Words in videos",
    name: "PP-OCR",
    by: "PaddlePaddle",
    part: "Reads captions and titles in the videos you learn a style from.",
    license: {
      name: "Apache 2.0",
      url: "https://github.com/PaddlePaddle/PaddleOCR/blob/main/LICENSE",
    },
    links: [
      { label: "Source", url: "https://github.com/PaddlePaddle/PaddleOCR" },
    ],
  },
  {
    slug: "uhm",
    role: "Filler words",
    name: "Uhm",
    by: "Desert Ant Labs",
    part: "Finds filler words such as um, uh and hmm.",
    license: {
      name: "Desert Ant Labs Source-Available License",
      url: "https://license.desertant.com",
    },
    links: [{ label: "About Uhm", url: "https://desertant.com/models/uhm/" }],
  },
];

export const APP_LIBRARIES: Billing[] = [
  ["Tauri", "Apache-2.0 or MIT", "https://tauri.app"],
  ["React", "MIT", "https://react.dev"],
  ["ONNX Runtime Web", "MIT", "https://github.com/microsoft/onnxruntime"],
  ["LiteRT.js", "Apache-2.0", "https://github.com/google-ai-edge/LiteRT"],
  ["ffmpeg.wasm", "MIT", "https://github.com/ffmpegwasm/ffmpeg.wasm"],
  ["Konva and react-konva", "MIT", "https://konvajs.org"],
  ["AI SDK", "Apache-2.0", "https://github.com/vercel/ai"],
  [
    "IMG.LY Background Removal",
    "AGPL-3.0",
    "https://github.com/imgly/background-removal-js",
  ],
  ["Loro", "MIT", "https://github.com/loro-dev/loro"],
  ["Zustand", "MIT", "https://github.com/pmndrs/zustand"],
  ["React Flow", "MIT", "https://github.com/xyflow/xyflow"],
  ["Streamdown", "Apache-2.0", "https://github.com/vercel/streamdown"],
  ["Radix UI", "MIT", "https://github.com/radix-ui/primitives"],
  ["Base UI", "MIT", "https://github.com/mui/base-ui"],
  ["Recharts", "MIT", "https://github.com/recharts/recharts"],
  ["cmdk", "MIT", "https://github.com/pacocoursey/cmdk"],
  ["Ding", "MIT", "https://github.com/YusufCeng1z/ding"],
  ["gifenc", "MIT", "https://github.com/mattdesl/gifenc"],
  ["Lucide", "ISC", "https://lucide.dev"],
  ["Tabler Icons", "MIT", "https://github.com/tabler/tabler-icons"],
  ["PostHog JS", "Apache-2.0", "https://github.com/PostHog/posthog-js"],
  ["Tailwind CSS", "MIT", "https://tailwindcss.com"],
];

export const TOOLS: Billing[] = [
  [
    "FFmpeg",
    "LGPL-2.1-or-later, with GPL parts",
    "https://ffmpeg.org/legal.html",
  ],
  [
    "Real-ESRGAN upscaler",
    "BSD-3-Clause",
    "https://github.com/xinntao/Real-ESRGAN",
  ],
];

export const SITE_LIBRARIES: Billing[] = [
  ["Next.js", "MIT", "https://nextjs.org"],
  ["Motion", "MIT", "https://motion.dev"],
  ["Better Auth", "MIT", "https://github.com/better-auth/better-auth"],
  ["Polar Checkout", "Apache-2.0", "https://github.com/polarsource/polar"],
  ["TanStack Form and Query", "MIT", "https://tanstack.com"],
  ["Zod", "MIT", "https://zod.dev"],
  ["beUI", "MIT", "https://beui.dev"],
];

export const TYPEFACES: Billing[] = [
  [
    "Bricolage Grotesque",
    "SIL Open Font License 1.1",
    "https://fonts.google.com/specimen/Bricolage+Grotesque",
  ],
  [
    "Instrument Sans",
    "SIL Open Font License 1.1",
    "https://fonts.google.com/specimen/Instrument+Sans",
  ],
];
