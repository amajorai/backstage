// Plain data shared by the landing page (client) and the SEO metadata and
// structured data (server). Keep it free of "use client" so server code gets
// real values instead of client references.

export const SITE_URL = "https://backstage.amajor.ai";
export const SITE_NAME = "Backstage";
export const GITHUB_URL = "https://github.com/amajorai/backstage";
export const DOCS_URL = "https://docs-backstage.amajor.ai";
export const X_HANDLE = "@amajor_ai";

// The price and its launch discount live in ./price, which flips by date.

/**
 * Where "Buy" goes: the "Website" checkout link of the Backstage Lifetime
 * product in the A Major Polar organization, with the launch discount applied.
 * NEXT_PUBLIC_POLAR_CHECKOUT_URL replaces it, for example with a sandbox link.
 */
export const CHECKOUT_URL =
  process.env.NEXT_PUBLIC_POLAR_CHECKOUT_URL ??
  "https://buy.polar.sh/polar_cl_YAyF5Kznh3ZvXnjPNxRXDzL6iTBSxOCShxR4j47bTGp";

export const SEO_TITLE =
  "Backstage: the open-source Canva alternative, with screen recording and video";
export const SEO_DESCRIPTION =
  "A modern, open-source alternative to Canva, Screen Studio and CapCut that runs on your own computer. Agentic video and image editing, with screen recording and screenshots, for Mac, Windows and Linux. Do it yourself or hand it to an AI agent. Pay once, no subscription.";

export const SEO_KEYWORDS = [
  "screen recorder",
  "video editor",
  "thumbnail maker",
  "image editor",
  "screen recording software",
  "open source screen recorder",
  "Loom alternative",
  "Screen Studio alternative",
  "Canva alternative",
  "open source Canva alternative",
  "self-hosted Canva alternative",
  "local-first design app",
  "CapCut alternative",
  "open source Screen Studio alternative",
  "auto zoom screen recorder",
  "AI video editor",
  "Claude Code",
  "MCP",
  "desktop app",
  "Mac",
  "Windows",
  "Linux",
];

export const FEATURES = [
  "Screen, window and area recording",
  "Camera bubble and microphone",
  "Cursor tracking and automatic zooms",
  "Timeline video editor with fast export",
  "Layer-based image and thumbnail editor",
  "On-device background removal",
  "AI agents through a local MCP bridge (Claude Code, Claude Agent SDK, Ryu)",
  "Works offline, footage never uploaded",
  "Open source under AGPL-3.0",
];

export const FAQ_ITEMS = [
  {
    q: "Wasn't Backstage a thumbnail app?",
    a: "It started as one, and the thumbnail maker is still here. Around it there is now a screen recorder, a video editor and a way in for AI agents, so the whole video gets made in one app.",
  },
  {
    q: "Is it a Canva alternative?",
    a: "For thumbnails, social images and video, yes. You get a layer editor with templates, background removal and export to PNG, JPEG, WebP, PDF and SVG, plus a screen recorder with automatic zooms and a timeline video editor. The difference is where it runs: everything happens on your own computer, the code is open source, and you pay once instead of every month.",
  },
  {
    q: "Can I self-host it?",
    a: "There's nothing to host. Backstage is a desktop app that runs entirely on your own computer and works offline, with no server of ours in the middle. The full source is on GitHub under AGPL-3.0, so you can also build it yourself.",
  },
  {
    q: "Is there a free version?",
    a: "Yes, and it isn't a trial. Every feature works for free, with unlimited recording, editing and exports. The only difference is a small “Made with Backstage” badge in the corner of exported files. A license removes it.",
  },
  {
    q: "What does lifetime mean?",
    a: "You pay once and Backstage works on your machine for good. There is no subscription, no expiry and no credits meter. Your purchase includes one year of updates from the day you buy. After that year your app keeps running as it is, and you only renew if you want newer versions.",
  },
  {
    q: "Which agents can use it?",
    a: "Claude Code, anything built on the Claude Agent SDK, and Ryu. They connect to Backstage over a local connection on your own machine, protected by a token, and get the same tools you have: recording, video editing, image editing and export.",
  },
  {
    q: "Do I have to use AI?",
    a: "No. The recorder, the video editor, the layer editor, the gallery and export all work with AI switched off. Background removal runs on your device and needs no key.",
  },
  {
    q: "Why do I bring my own key?",
    a: "AI generation costs compute. Other tools fold that into a monthly fee and then ration what you use. Backstage uses your own key, so you pay only for what you generate. Image generation runs on Google's Gemini API with a key from aistudio.google.com.",
  },
  {
    q: "Is my footage uploaded anywhere?",
    a: "No. Recordings, edits and exports stay on your disk. AI requests you choose to make go straight from your machine to the provider on your own key. The only file of yours that comes to us is one you add to a scheduled post on this site. The app also sends usage statistics and error reports, never your footage, and you can switch both off in Settings. The privacy page lists everything.",
  },
  {
    q: "Can I use it on more than one machine?",
    a: "Yes. Your license works on up to 5 of your own devices at the same time. To move it, deactivate an old one in Settings or in your Polar portal.",
  },
  {
    q: "What about refunds?",
    a: "You have 30 days to ask for your money back, no questions. Reply to the receipt email or message us on X and we refund you within 24 hours.",
  },
  {
    q: "What if the app shuts down?",
    a: "Backstage is open source under AGPL-3.0 and the full source is on GitHub. Your installed copy keeps running. If we ever stop maintaining it, you can build it yourself, fork it, or pay someone to keep it going.",
  },
  {
    q: "Can I use the cutouts commercially?",
    a: "Yes, with the default build: its background removal model has a permissive license. The optional open-source build can use BRIA RMBG-1.4, which gives sharper cutouts but is licensed for non-commercial use only.",
  },
];
