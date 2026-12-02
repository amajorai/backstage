import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { GITHUB_URL } from "@/components/landing/content";
import { Valance } from "@/components/landing/hero";
import { StagePage } from "@/components/landing/stage-page";

// Third-party notices. Licenses are the `license` fields of each package's
// own package.json (or its LICENSE file where the field points to it).
// Credit for models and libraries lives here and in the app's Settings only.

const TITLE = "Credits";
const DESCRIPTION =
  "The open models, open-source libraries and typefaces Backstage is built on, with their makers and licenses.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/credits" },
  openGraph: {
    type: "website",
    url: "/credits",
    siteName: "Backstage",
    title: `${TITLE} | Backstage`,
    description: DESCRIPTION,
    images: [{ url: "/opengraph-image.jpg", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    site: "@amajor_ai",
    title: `${TITLE} | Backstage`,
    description: DESCRIPTION,
    images: ["/opengraph-image.jpg"],
  },
};

interface Lead {
  by: string;
  gel: string;
  license: { name: string; url: string };
  links: { label: string; url: string }[];
  name: string;
  /** What it does in Backstage. */
  part: string;
  /** Anything the license asks us to say. */
  note?: string;
  role: string;
}

/** The leads: the models and the model runtime the local AI is built on. */
const LEADS: Lead[] = [
  {
    role: "Transcription",
    name: "NVIDIA Parakeet TDT 0.6B v3",
    by: "NVIDIA",
    gel: "var(--gel-cyan)",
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
    role: "Runs Parakeet",
    name: "parakeet.js",
    by: "Yunus Seyhan Dede",
    gel: "var(--gel-violet)",
    part: "Runs Parakeet on your machine, on the graphics card when it can.",
    license: {
      name: "MIT",
      url: "https://github.com/ysdede/parakeet.js",
    },
    links: [{ label: "Source", url: "https://github.com/ysdede/parakeet.js" }],
  },
  {
    role: "Silence detection",
    name: "Silero VAD",
    by: "Silero Team",
    gel: "var(--gel-lime)",
    part: "Finds the silences to cut. Works in any language.",
    license: {
      name: "MIT",
      url: "https://github.com/snakers4/silero-vad",
    },
    links: [{ label: "Source", url: "https://github.com/snakers4/silero-vad" }],
  },
  {
    role: "Filler words",
    name: "Uhm",
    by: "Desert Ant Labs",
    gel: "var(--gel-pink)",
    part: "Finds filler words such as um, uh and hmm.",
    license: {
      name: "Desert Ant Labs Source-Available License",
      url: "https://license.desertant.com",
    },
    links: [{ label: "About Uhm", url: "https://desertant.com/models/uhm/" }],
  },
];

type Credit = readonly [name: string, license: string, url: string];

const APP_LIBRARIES: Credit[] = [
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
  ["Zustand", "MIT", "https://github.com/pmndrs/zustand"],
  ["React Flow", "MIT", "https://github.com/xyflow/xyflow"],
  ["Streamdown", "Apache-2.0", "https://github.com/vercel/streamdown"],
  ["Radix UI", "MIT", "https://github.com/radix-ui/primitives"],
  ["Base UI", "MIT", "https://github.com/mui/base-ui"],
  ["Recharts", "MIT", "https://github.com/recharts/recharts"],
  ["cmdk", "MIT", "https://github.com/pacocoursey/cmdk"],
  ["Sonner", "MIT", "https://github.com/emilkowalski/sonner"],
  ["JSZip", "MIT or GPL-3.0-or-later", "https://github.com/Stuk/jszip"],
  ["gifenc", "MIT", "https://github.com/mattdesl/gifenc"],
  ["Lucide", "ISC", "https://lucide.dev"],
  ["Tabler Icons", "MIT", "https://github.com/tabler/tabler-icons"],
  ["PostHog JS", "Apache-2.0", "https://github.com/PostHog/posthog-js"],
  ["Tailwind CSS", "MIT", "https://tailwindcss.com"],
];

const TOOLS: Credit[] = [
  [
    "FFmpeg, downloaded by the studio",
    "LGPL-2.1-or-later, with GPL parts",
    "https://ffmpeg.org/legal.html",
  ],
];

const SITE_LIBRARIES: Credit[] = [
  ["Next.js", "MIT", "https://nextjs.org"],
  ["React", "MIT", "https://react.dev"],
  ["Motion", "MIT", "https://motion.dev"],
  ["Better Auth", "MIT", "https://github.com/better-auth/better-auth"],
  ["Polar Checkout", "Apache-2.0", "https://github.com/polarsource/polar"],
  ["TanStack Form and Query", "MIT", "https://tanstack.com"],
  ["Zod", "MIT", "https://zod.dev"],
];

const TYPEFACES: Credit[] = [
  [
    "Fraunces",
    "SIL Open Font License 1.1",
    "https://fonts.google.com/specimen/Fraunces",
  ],
  [
    "Barlow Condensed",
    "SIL Open Font License 1.1",
    "https://fonts.google.com/specimen/Barlow+Condensed",
  ],
  [
    "Instrument Sans",
    "SIL Open Font License 1.1",
    "https://fonts.google.com/specimen/Instrument+Sans",
  ],
];

function Billing({ credits, title }: { credits: Credit[]; title: string }) {
  return (
    <div className="cr-billing">
      <h3 className="bs-label">{title}</h3>
      <ul>
        {credits.map(([name, license, url]) => (
          <li key={`${title}-${name}`}>
            <a href={url} rel="noopener" target="_blank">
              <span className="cr-bill-name">{name}</span>
              <span aria-hidden="true" className="cr-bill-dots" />
              <span className="cr-bill-license">{license}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function CreditsPage() {
  return (
    <StagePage action={{ href: "/download", label: "Download" }}>
      <section className="cr-stage bs-on-stage">
        <div aria-hidden="true" className="bs-backdrop" />
        <div aria-hidden="true" className="bs-floor" />
        <Valance />
        <div className="cr-head">
          <span className="bs-label sd-kicker">Curtain call</span>
          <h1 className="bs-display">
            Credits, <em>with thanks.</em>
          </h1>
          <p className="bs-lead">
            Backstage stands on open models and open-source code. Here is who
            made them, and the licenses they come under.
          </p>
        </div>
        <ol className="cr-line">
          {LEADS.map((lead) => (
            <li
              className="cr-bow"
              key={lead.name}
              style={{ "--gel": lead.gel } as CSSProperties}
            >
              <a className="cr-bow-card" href={`#${slug(lead.name)}`}>
                <span className="bs-label cr-bow-role">{lead.role}</span>
                <span className="cr-bow-name">{lead.name}</span>
                <span className="cr-bow-by">{lead.by}</span>
              </a>
              <span aria-hidden="true" className="cr-bow-mark" />
            </li>
          ))}
        </ol>
      </section>

      <section className="cr-leads">
        <div className="bs-wrap">
          <div className="cr-section-head">
            <span className="bs-label sd-kicker">Featuring</span>
            <h2 className="bs-display">
              The models in <em>the local AI.</em>
            </h2>
          </div>
          <div className="cr-lead-grid">
            {LEADS.map((lead) => (
              <article
                className="cr-lead"
                id={slug(lead.name)}
                key={lead.name}
                style={{ "--gel": lead.gel } as CSSProperties}
              >
                <span className="bs-label cr-lead-role">{lead.role}</span>
                <h3 className="bs-display">{lead.name}</h3>
                <p className="cr-lead-by">by {lead.by}</p>
                <p>{lead.part}</p>
                {lead.note ? <p className="cr-lead-note">{lead.note}</p> : null}
                <dl>
                  <dt className="bs-label">License</dt>
                  <dd>
                    <a href={lead.license.url} rel="noopener" target="_blank">
                      {lead.license.name}
                    </a>
                  </dd>
                </dl>
                <p className="cr-lead-links">
                  {lead.links.map((link) => (
                    <a
                      href={link.url}
                      key={link.url}
                      rel="noopener"
                      target="_blank"
                    >
                      {link.label}
                    </a>
                  ))}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="cr-company">
        <div className="bs-wrap">
          <div className="cr-section-head">
            <span className="bs-label sd-kicker">The company</span>
            <h2 className="bs-display">
              Open source, <em>front to back.</em>
            </h2>
            <p className="cr-section-lead">
              The main libraries in the app and on this site. Every package
              keeps its own license file in the source.
            </p>
          </div>
          <div className="cr-programme">
            <Billing credits={APP_LIBRARIES} title="In the app" />
            <div className="cr-programme-side">
              <Billing credits={TOOLS} title="Tools" />
              <Billing credits={SITE_LIBRARIES} title="On this site" />
              <Billing credits={TYPEFACES} title="Typefaces" />
            </div>
          </div>
          <div className="cr-own">
            <p>
              Backstage itself is open source under the{" "}
              <a
                href={`${GITHUB_URL}/blob/master/LICENSE`}
                rel="noopener"
                target="_blank"
              >
                GNU Affero General Public License 3.0
              </a>
              . The full list of packages, with every license, is in{" "}
              <a href={GITHUB_URL} rel="noopener" target="_blank">
                the source on GitHub
              </a>
              .
            </p>
          </div>
        </div>
      </section>
    </StagePage>
  );
}

function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(NON_WORD, "-")
    .replace(EDGE_DASH, "");
}

const NON_WORD = /[^a-z0-9]+/g;
const EDGE_DASH = /^-|-$/g;
