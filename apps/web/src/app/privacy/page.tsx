import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";
import { StagePage } from "@/components/landing/stage-page";

// Every fact on this page was checked against the app's code (branches
// claude/merge-all, claude/local-ai and claude/ai-providers, 30 November
// 2026). Where the code could not confirm a fact, there is a TODO next to it.

const TITLE = "Privacy";
const DESCRIPTION =
  "What Backstage keeps on your machine, and every time the app or this site sends something out: model downloads, a license check, AI you ask for, and analytics you can switch off.";
const UPDATED = "30 November 2026";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/privacy" },
  openGraph: {
    type: "website",
    url: "/privacy",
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

const PARAKEET_FILES =
  "https://huggingface.co/ysdede/parakeet-tdt-0.6b-v3-onnx";

/** What stays on stage: the props on the plan in the header. */
const ON_STAGE = [
  "Recordings",
  "Video edits",
  "Images and thumbnails",
  "Transcripts",
  "Captions",
  "Silence and filler cuts",
  "Your AI keys, locked",
] as const;

/** What goes out of the stage door, with the gel each note is pinned in. */
const OUT_THE_DOOR = [
  {
    gel: "var(--gel-cyan)",
    title: "Model downloads",
    when: "Files only. Nothing of yours goes up.",
    href: "#downloads",
  },
  {
    gel: "var(--gel-amber)",
    title: "Filler word license check",
    when: "About once a month. No audio, no text.",
    href: "#license-check",
  },
  {
    gel: "var(--gel-pink)",
    title: "Your AI provider",
    when: "Only when you use an AI feature.",
    href: "#ai",
  },
  {
    gel: "var(--gel-lime)",
    title: "Usage analytics and logs",
    when: "You can switch both off.",
    href: "#analytics",
  },
  {
    gel: "var(--gel-violet)",
    title: "License key, with Polar",
    when: "When you activate and when the app starts.",
    href: "#account",
  },
] as const;

const SCENES = [
  ["on-your-machine", "On your machine"],
  ["downloads", "Models the app downloads"],
  ["license-check", "The filler word license check"],
  ["ai", "AI, when you ask for it"],
  ["analytics", "Analytics and logs"],
  ["account", "Your account, payment and updates"],
  ["choices", "Your choices"],
] as const;

function StagePlan() {
  return (
    <figure className="pv-plan">
      <div className="pv-stage">
        <span aria-hidden="true" className="pv-stage-valance" />
        <span aria-hidden="true" className="pv-stage-light" />
        <figcaption className="bs-label pv-plan-label">
          On stage: your machine
        </figcaption>
        <ul className="pv-props">
          {ON_STAGE.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <span aria-hidden="true" className="pv-stage-floor" />
      </div>

      <div aria-hidden="true" className="pv-path">
        <span className="pv-path-door" />
      </div>

      <div className="pv-board">
        <span className="bs-label pv-plan-label">Out the stage door</span>
        <ol className="pv-notes">
          {OUT_THE_DOOR.map((note, index) => (
            <li
              key={note.title}
              style={{ "--gel": note.gel, "--i": index } as CSSProperties}
            >
              <a href={note.href}>
                <strong>{note.title}</strong>
                <span>{note.when}</span>
              </a>
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
}

function Scene({
  children,
  id,
  index,
  title,
}: {
  children: ReactNode;
  id: string;
  index: number;
  title: string;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className="pv-scene" id={id}>
      <span className="bs-label pv-scene-no">Scene {index}</span>
      <h2 className="bs-display" id={`${id}-title`}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A paper ledger: one row per item, three short columns. */
function Ledger({
  head,
  rows,
}: {
  head: [string, string, string];
  rows: [ReactNode, ReactNode, ReactNode][];
}) {
  return (
    <div className="pv-ledger">
      <table>
        <thead>
          <tr>
            {head.map((cell) => (
              <th className="bs-label" key={cell} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list that never reorders
            <tr key={index}>
              <th scope="row">{row[0]}</th>
              <td data-label={head[1]}>{row[1]}</td>
              <td data-label={head[2]}>{row[2]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function PrivacyPage() {
  return (
    <StagePage action={{ href: "/download", label: "Download" }}>
      <section className="pv-hero bs-on-stage">
        <div aria-hidden="true" className="pv-hero-bg" />
        <div className="bs-wrap pv-hero-grid">
          <div className="pv-hero-copy">
            <span className="bs-label sd-kicker">House notes · Privacy</span>
            <h1 className="bs-display">
              Your work stays <em>on stage.</em>
            </h1>
            <p className="bs-lead">
              Backstage runs on your own machine. Your recordings, edits and
              transcripts stay there. This page lists every time the app or
              this site sends something out, what goes, and how to stop it.
            </p>
            <p className="bs-label pv-updated">Last updated {UPDATED}</p>
          </div>
          <StagePlan />
        </div>
      </section>

      <div className="pv-body">
        <div className="bs-wrap pv-layout">
          <nav aria-label="On this page" className="pv-index">
            <span className="bs-label">In this programme</span>
            <ol>
              {SCENES.map(([id, label], index) => (
                <li key={id}>
                  <a href={`#${id}`}>
                    <span className="bs-display pv-index-no">{index + 1}</span>
                    <span>{label}</span>
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <div className="pv-scenes">
            <Scene id="on-your-machine" index={1} title="On your machine">
              <p>
                Your recordings, video projects, images, exports, transcripts
                and captions are files on your own disk. We have no server
                that stores them, and the app never uploads them on its own.
              </p>
              <p>
                Transcription, captions, silence cuts and filler word cuts run
                on your machine, with three local models:
              </p>
              <Ledger
                head={["Model", "What it does", "Where it runs"]}
                rows={[
                  [
                    "NVIDIA Parakeet TDT 0.6B v3, through parakeet.js",
                    "Turns speech into text, with a time on every word",
                    "On your machine",
                  ],
                  [
                    "Silero VAD",
                    "Finds the silences to cut",
                    "On your machine, built into the app",
                  ],
                  [
                    "Uhm, by Desert Ant Labs",
                    "Finds filler words such as um, uh and hmm",
                    "On your machine",
                  ],
                ]}
              />
              <p>
                Your audio, and the text these models write, never go to us,
                to the people who made the models, or to analytics.
              </p>
            </Scene>

            <Scene id="downloads" index={2} title="Models the app downloads">
              <p>
                Two of the models are too big to ship inside the app, so it
                downloads them from where their makers publish them. A download
                asks for a file and sends nothing of yours. Like any web
                request, the host can see your IP address.
              </p>
              <Ledger
                head={["File", "From", "When"]}
                rows={[
                  [
                    "Parakeet, 640 MB to 1.2 GB",
                    <>
                      Hugging Face,{" "}
                      <a href={PARAKEET_FILES} rel="noopener" target="_blank">
                        ysdede/parakeet-tdt-0.6b-v3-onnx
                      </a>
                      . Fixed to one version, and every file is checked against
                      its SHA-256 fingerprint before use.
                    </>,
                    "Once, the first time you transcribe. After that it works offline.",
                  ],
                  [
                    "Uhm, 24 MB",
                    "Desert Ant Labs' repository on Hugging Face, fetched by their own toolkit.",
                    "The first time you look for filler words after each app start. It is kept in memory only.",
                  ],
                  [
                    "Silero VAD, 2 MB",
                    "Built into the app.",
                    "Never. There is nothing to download.",
                  ],
                ]}
              />
              <p>
                You can delete the downloaded models in Settings, under Local
                AI.
              </p>
              <p>
                The studio can also download FFmpeg, the tool that records and
                exports video, from one fixed release on GitHub. It is checked
                the same way before it runs. Logo search sends the words you
                type to svgl.app, and animated emoji load from GitHub when you
                open them.
              </p>
              {/* TODO(owner): confirm and list the hosts of the other
                  on-demand downloads before publishing: the background
                  removal model (@imgly/background-removal), the upscaler
                  (Real-ESRGAN release on GitHub, upscale.rs), the local search
                  models (fastembed, Nomic Embed), the optional BRIA RMBG
                  build, and ffmpeg.wasm from unpkg.com (video-encoder.ts). */}
            </Scene>

            <Scene
              id="license-check"
              index={3}
              title="The filler word license check"
            >
              <p>
                Uhm comes with a license from Desert Ant Labs. To count how
                many devices use it, their toolkit checks the license about
                once a month while you use filler word detection.
              </p>
              <div className="pv-callsheet">
                <span className="bs-label">What the check sends</span>
                <ul>
                  <li>A random install ID that their toolkit makes</li>
                  <li>The app's ID</li>
                  <li>Which model</li>
                  <li>Version numbers</li>
                  <li>Your platform</li>
                </ul>
                <p>
                  It never sends audio or text, and the install ID is not
                  linked to your name or account.
                </p>
              </div>
              {/* TODO(owner): the list above is from the owner's brief. The
                  code confirms "no audio, no text", a random install id kept
                  by the SDK and the app id (desert-ant.ts). Model, versions
                  and platform happen inside the SDK and were not checked.
                  Also confirm whether the SDK's "telemetry requests"
                  (desert-ant.ts comment) are the same request as the check. */}
              <p>
                If you never use filler word detection, the toolkit never loads
                and no check is made. If the check cannot connect, filler word
                detection waits until you are back online. Everything else
                keeps working.
              </p>
            </Scene>

            <Scene id="ai" index={4} title="AI, when you ask for it">
              <p>
                AI features are optional. The recorder, the editors and export
                all work with AI switched off. When you do use one, such as
                naming a thumbnail, writing carousel text, making an image or
                asking the chat, the app sends your prompt and what the feature
                needs, for example the image to name, to the provider you
                picked in Settings, under AI.
              </p>
              <p>You choose the provider:</p>
              <ul className="pv-list">
                <li>
                  <strong>Your own key</strong> for a cloud provider such as
                  Anthropic, OpenAI, Google Gemini or OpenRouter. The request
                  goes straight from your machine to that provider, under their
                  terms. It does not pass through us. Your key is stored
                  encrypted on your machine, with its lock in your system
                  keychain.
                </li>
                <li>
                  <strong>A local model</strong> in Ollama or LM Studio on this
                  computer. The request stays on your machine.
                </li>
                <li>
                  <strong>A tool you already use</strong>, such as Claude Code,
                  Codex or Gemini CLI. Backstage hands the request to that
                  tool, and it goes wherever that tool sends it, under its own
                  terms.
                </li>
              </ul>
              <p>
                Agents you connect to Backstage, such as Claude Code, talk to it
                over a private connection on your own machine, locked with a
                token. They can use Backstage's tools, including your
                transcripts, and send what they read to their own AI provider.
              </p>
            </Scene>

            <Scene id="analytics" index={5} title="Analytics and logs">
              <h3 className="pv-sub">In the app</h3>
              <ul className="pv-list">
                <li>
                  <strong>Product analytics</strong>, with PostHog: which
                  screens you open and which buttons you click, so we can see
                  what to fix. A click can include the label of what you
                  clicked. Transcript words and captions are never captured,
                  and your sessions are never recorded. On by default. Switch
                  it off in Settings, under Analytics &amp; Telemetry.
                </li>
                <li>
                  <strong>Diagnostic logging</strong>, with Axiom: app logs and
                  error reports, so we can find bugs. The text the local models
                  write is never logged. On by default. Switch it off in the
                  same place.
                </li>
              </ul>
              <h3 className="pv-sub">On this site</h3>
              <ul className="pv-list">
                <li>
                  The public pages, such as the home page, the download page
                  and this one, load no analytics. The home page asks GitHub
                  for the star count, straight from your browser.
                </li>
                <li>
                  The account pages (sign in, dashboard and the page after you
                  buy) use PostHog for page views and clicks, and Axiom for
                  page speed. PostHog keeps an ID in a cookie and in local
                  storage. You can switch both off in your dashboard, under
                  Settings.
                </li>
                <li>
                  Our web server keeps request traces, which are timings and
                  errors, so we can find faults.
                </li>
              </ul>
            </Scene>

            <Scene
              id="account"
              index={6}
              title="Your account, payment and updates"
            >
              <ul className="pv-list">
                <li>
                  <strong>Buying.</strong> Polar runs the checkout. Your card
                  details go to Polar, not to us.
                </li>
                <li>
                  <strong>Your license key.</strong> When you activate a key,
                  the app sends the key and a device label (the word Desktop
                  and the time) to Polar. It checks the key with Polar when the
                  app starts. Deactivating frees the device.
                </li>
                <li>
                  <strong>An account on this site.</strong> Your name, email
                  address and password are kept in our database. The password
                  is stored as a hash, never as plain text. We email you a link
                  to confirm the address.
                </li>
                <li>
                  <strong>The download link by email.</strong> If you ask for
                  it, we send your email address to our mail service to send
                  that one email. To limit how many we send each day, we keep a
                  scrambled copy (a hash) of the address for 48 hours. We do not
                  add you to a mailing list.
                </li>
                <li>
                  <strong>Updates.</strong> The app checks GitHub for new
                  versions.
                </li>
                <li>
                  <strong>YouTube.</strong> If you connect your channel, the app
                  talks to YouTube directly, with your sign-in, to show your
                  channel stats and upload the thumbnails you choose. The
                  sign-in stays encrypted on your machine.
                </li>
              </ul>
            </Scene>

            <Scene id="choices" index={7} title="Your choices">
              <ul className="pv-list">
                <li>
                  Switch off product analytics and diagnostic logging in
                  Settings.
                </li>
                <li>Delete the downloaded models in Settings, under Local AI.</li>
                <li>Remove a provider key in Settings, under AI.</li>
                <li>
                  To see or delete what we hold about your account, email{" "}
                  <a href="mailto:hello@amajor.ai">hello@amajor.ai</a>.
                </li>
              </ul>
              <p className="pv-sign">
                When the app changes what it sends, we change this page and
                the date at the top.
              </p>
            </Scene>
          </div>
        </div>
      </div>
    </StagePage>
  );
}
