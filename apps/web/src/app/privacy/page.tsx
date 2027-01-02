import { JsonLd } from "@/components/json-ld";
import {
  HouseHead,
  Ledger,
  Programme,
  Scene,
} from "@/components/landing/site/house-notes";
import { SiteFrame } from "@/components/landing/site/site-frame";
import { pageJsonLd } from "@/lib/json-ld";
import { pageMetadata } from "@/lib/page-metadata";
import { sitePage } from "@/lib/site-pages";
import { StagePlan } from "./stage-plan";

// Every fact on this page was checked against the app's code on master
// (2 December 2026). When the app changes what it sends, change this page
// and the date below.
const UPDATED = "2 January 2027";

const PAGE = sitePage("/privacy");

export const metadata = pageMetadata(PAGE);

const PARAKEET_FILES =
  "https://huggingface.co/ysdede/parakeet-tdt-0.6b-v3-onnx";

const SCENES = [
  ["on-your-machine", "On your machine"],
  ["downloads", "What the app downloads"],
  ["license-check", "The filler word license check"],
  ["ai", "AI, when you ask for it"],
  ["analytics", "Analytics and logs"],
  ["account", "Your account, payment and updates"],
  ["choices", "Your choices"],
] as const;

export default function PrivacyPage() {
  return (
    <SiteFrame cta={{ href: "/download", label: "Download" }}>
      <JsonLd data={pageJsonLd(PAGE)} />
      <HouseHead
        aside={<StagePlan />}
        eyebrow="House notes: privacy"
        lead={
          <>
            <p>
              Backstage runs on your own machine. Your recordings, edits and
              transcripts stay there. This page lists every time the app or this
              site sends something out, what goes, and how to stop it.
            </p>
            <p>Last updated {UPDATED}</p>
          </>
        }
        title={
          <>
            Your work stays <em>on stage.</em>
          </>
        }
      />

      <div className="hn-body">
        <div className="bh-wrap hn-layout">
          <Programme scenes={SCENES} />
          <div className="hn-scenes">
            <Scene id="on-your-machine" index={1} title="On your machine">
              <p>
                Your recordings, video projects, images, exports, transcripts
                and captions are files on your own disk. We have no server that
                stores them, and the app never uploads them on its own. Only a
                file you add to a scheduled post on this site comes to us, as
                told under your account.
              </p>
              <p>
                Transcription, captions, silence cuts and filler word cuts run
                on your machine, with three local models:
              </p>
              <Ledger
                caption="Local models"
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
                    "PP-OCR",
                    "Reads captions and titles in the videos you learn a style from",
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
                Your audio, and the text these models write, never go to us, to
                the people who made the models, or to analytics.
              </p>
            </Scene>

            <Scene id="downloads" index={2} title="What the app downloads">
              <p>
                Some tools are too big to ship inside the app, so it downloads
                them the first time you need them, from where their makers
                publish them. A download asks for a file and sends nothing of
                yours. Like any web request, the host can see your IP address.
              </p>
              <Ledger
                caption="What the app downloads"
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
                    "FFmpeg",
                    "One fixed release on GitHub, checked the same way before it runs.",
                    "The first time the studio records or exports.",
                  ],
                  [
                    "The upscaler, Real-ESRGAN",
                    "One fixed release on GitHub.",
                    "The first time you upscale an image.",
                  ],
                  [
                    "Silero VAD, 2 MB",
                    "Built into the app.",
                    "Never. There is nothing to download.",
                  ],
                  [
                    "PP-OCR, 10 MB",
                    "Built into the app.",
                    "Never. There is nothing to download.",
                  ],
                ]}
              />
              <p>
                Background removal and image search also fetch their model files
                the first time you use them. Logo search sends the words you
                type to svgl.app, and animated emoji load from GitHub when you
                open them. You can delete the downloaded speech models in
                Settings, under Local AI.
              </p>
            </Scene>

            <Scene
              id="license-check"
              index={3}
              title="The filler word license check"
            >
              <p>
                Uhm comes with a license from Desert Ant Labs. To count how many
                devices use it, their toolkit checks the license about once a
                month while you use filler word detection.
              </p>
              <div className="hn-callsheet">
                <span className="bh-sign">What the check sends</span>
                <ul>
                  <li>A random install ID that their toolkit makes</li>
                  <li>The app's ID</li>
                  <li>Which model</li>
                  <li>Version numbers</li>
                  <li>Your platform</li>
                </ul>
                <p>
                  It never sends audio or text, and the install ID is not linked
                  to your name or account.
                </p>
              </div>
              <p>
                If you never use filler word detection, the toolkit never loads
                and no check is made. If the check cannot connect, filler word
                detection waits until you are back online. Everything else keeps
                working.
              </p>
            </Scene>

            <Scene id="ai" index={4} title="AI, when you ask for it">
              <p>
                AI features are optional. The recorder, the editors and export
                all work without them. When you use one, such as making an
                image, editing a layer with a prompt or asking the chat, the app
                sends your prompt and what the feature needs, for example the
                image to change, to Google's Gemini API with your own key.
              </p>
              <ul className="hn-list">
                <li>
                  <strong>Straight to the provider.</strong> The request goes
                  from your machine to Google, under Google's terms. It does not
                  pass through us.
                </li>
                <li>
                  <strong>Your key stays locked.</strong> It is stored encrypted
                  on your machine, with its lock in your system keychain. Remove
                  it any time in Settings.
                </li>
                <li>
                  <strong>YouTube links you add as style references.</strong>{" "}
                  Only after you agree in the app, Backstage sends the links of
                  these public videos, with questions about how they are edited,
                  to the Gemini API with your own key. Google takes the videos
                  from YouTube. Reference videos you add as files are measured
                  on your machine and are not sent.
                </li>
                <li>
                  <strong>Agents you connect</strong>, such as Claude Code, talk
                  to Backstage over a private connection on your own machine,
                  locked with a token. They can use Backstage's tools, including
                  your transcripts, and send what they read to their own AI
                  provider.
                </li>
              </ul>
              <p>
                More providers, including models that run on your own computer,
                are on the way. This page will say so when they ship.
              </p>
            </Scene>

            <Scene id="analytics" index={5} title="Analytics and logs">
              <h3>In the app</h3>
              <ul className="hn-list">
                <li>
                  <strong>Product analytics</strong>, with PostHog: which
                  screens you open and which buttons you click, so we can see
                  what to fix. A click can include the label of what you
                  clicked. Transcript words and captions are never captured, and
                  your sessions are never recorded. On by default. Switch it off
                  in Settings, under Analytics &amp; Telemetry.
                </li>
                <li>
                  <strong>Diagnostic logging</strong>, with Axiom: app logs and
                  error reports, so we can find bugs. The text the local models
                  write is never logged. On by default. Switch it off in the
                  same place.
                </li>
                <li>
                  <strong>Error reports</strong>, to this site: when the app
                  crashes or runs into an error it did not expect, it sends what
                  failed and where in our code, the app version, your system,
                  the page of the app and the last steps before it. For a crash
                  of the whole app or of a window, that is the error code of the
                  system, the program part it happened in and the place in that
                  part, or which window it was, never a copy of the memory. A
                  crash is sent the next time the app runs. They follow the
                  Diagnostic logging switch: when it is off, none are sent.
                </li>
                <li>
                  <strong>Report a problem</strong>, to this site, only when you
                  press Send: your words, with the app version, your system, the
                  page of the app and the last steps. The app log goes with it
                  only if you attach it, and the app shows you the log first.
                </li>
                <li>
                  Passwords, keys, email addresses and the paths of your files
                  are taken out of both kinds of report before they leave your
                  computer. We delete them after 30 days.
                </li>
              </ul>
              <h3>On this site</h3>
              <ul className="hn-list">
                <li>
                  Every page counts visits with Plausible, which we run on our
                  own server. It sets no cookies and keeps no personal data: it
                  counts page views, the site that sent you and the links you
                  follow out, with no ID that follows you between visits.
                </li>
                <li>
                  Every page with the site's menu at the top asks GitHub for the
                  star count, straight from your browser.
                </li>
                <li>
                  The forms to sign in, create an account and set a new password
                  use Cloudflare Turnstile to keep bots out. Cloudflare sees
                  your IP address and technical details of your browser.
                </li>
                <li>
                  The account pages (sign in, your account and the page after
                  you buy) use PostHog for page views and clicks, and Axiom for
                  page speed. PostHog keeps an ID in a cookie and in local
                  storage. You can switch both off on your account page.
                </li>
                <li>
                  Our web server keeps request traces, which are timings and
                  errors, so we can find faults.
                </li>
                <li>
                  When a page fails in your browser, it sends us an error
                  report: what failed and where in our code, the page address
                  without anything after a ? or #, the page that linked there,
                  your window size and your browser's name, version and
                  language. Our server adds the country you are in and, if you
                  are signed in, your account ID, never your email or name. Text
                  that looks like an email address, a password, a key or the
                  path of a file on your computer is taken out. Plausible counts
                  these reports too, with the error ID and no personal data.
                </li>
                <li>
                  We keep error reports and our server's own error lines in our
                  database for 30 days, so we can find what went wrong when you
                  write to us. After that they are deleted.
                </li>
              </ul>
            </Scene>

            <Scene
              id="account"
              index={6}
              title="Your account, payment and updates"
            >
              <ul className="hn-list">
                <li>
                  <strong>Buying.</strong> Polar runs the checkout. Your card
                  details go to Polar, not to us.
                </li>
                <li>
                  <strong>Your license key.</strong> When you activate a key,
                  the app sends the key and a device label (the kind of system,
                  such as Windows PC, and a random code) to Polar. It checks the
                  key with Polar when the app starts. Deactivating frees the
                  device.
                </li>
                <li>
                  <strong>An account on this site.</strong> Your name, email
                  address and password are kept in our database. The password is
                  stored as a hash, never as plain text. We email you a link to
                  confirm the address.
                </li>
                <li>
                  <strong>Scheduled social posts.</strong> When you link a
                  social account here, we keep its login encrypted, and delete
                  it when you unlink the account. We keep the captions and the
                  picture or video of a post to send them to the accounts you
                  chose at the time you chose. The file is deleted about a week
                  after the post went out, and about a month after one that did
                  not.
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
                  sign-in stays encrypted on your machine. When you or an agent
                  you connected adds YouTube links as style references, the app
                  asks YouTube for their titles, lengths and pictures, with your
                  own YouTube key if you set one up.
                </li>
              </ul>
            </Scene>

            <Scene id="choices" index={7} title="Your choices">
              <ul className="hn-list">
                <li>
                  Switch off product analytics and diagnostic logging in
                  Settings.
                </li>
                <li>
                  Delete the downloaded speech models in Settings, under Local
                  AI.
                </li>
                <li>Remove your Gemini key in Settings.</li>
                <li>
                  Stop sending YouTube links to Gemini on the Styles page.
                </li>
                <li>
                  To see or delete what we hold about your account, email{" "}
                  <a href="mailto:hello@amajor.ai">hello@amajor.ai</a>.
                </li>
              </ul>
              <p className="pv-sign">
                When the app changes what it sends, we change this page and the
                date at the top.
              </p>
            </Scene>
          </div>
        </div>
      </div>
    </SiteFrame>
  );
}
