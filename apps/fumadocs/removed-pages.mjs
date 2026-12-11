/**
 * Docs pages that were taken out, each with the user page that now answers
 * the same need. The docs are for people who use the app; pages for people
 * who build or extend Backstage itself were cut on 9 Dec 2026.
 *
 * next.config.mjs turns every entry into one permanent redirect, for the
 * page and for its Markdown copy, straight to the final page (no chains), so
 * an old link never ends on a 404. tests/removed-pages.test.ts checks that
 * each old page is gone and each target exists.
 */

/** Where each cut page's reader is sent now. */
const LICENSE = "/docs/reference/faq";
const INSTALL = "/docs/get-started/install";
const BRIDGE = "/docs/agents/mcp-bridge";
const AGENTS = "/docs/agents/overview";

/** The cut pages by name, with the page that replaces each. */
const cut = [
  ["license", LICENSE],
  ["build-from-source", INSTALL],
  ["bridge-settings", BRIDGE],
  ["mcp-protocol", BRIDGE],
  ["mcp-tools", AGENTS],
  ["mcp-tools-projects", AGENTS],
  ["mcp-tools-layers", AGENTS],
  ["mcp-tools-video", AGENTS],
];

/** Where each cut page lived before it moved to /docs/developers. */
const oldHome = {
  "bridge-settings": "agents",
  "build-from-source": "reference",
  license: "get-started",
  "mcp-protocol": "agents",
  "mcp-tools": "agents",
  "mcp-tools-layers": "agents",
  "mcp-tools-projects": "agents",
  "mcp-tools-video": "agents",
};

/**
 * Pages that moved on 10 Dec 2026, when the sidebar became task guides
 * (record, edit, add zooms and captions, export and share, design, agents).
 */
const moved = [
  ["/docs/edit/zooms", "/docs/zooms-and-captions/zooms"],
  [
    "/docs/edit/transcript-and-captions",
    "/docs/zooms-and-captions/transcript-and-captions",
  ],
  ["/docs/edit/export", "/docs/export/video"],
  ["/docs/design/export", "/docs/export/images"],
];

/**
 * Pages about features the release build does not have, cut on 11 Dec 2026:
 * the in-app Assistant chat was never in a release.
 */
const dropped = [["/docs/agents/assistant", AGENTS]];

/** @type {ReadonlyArray<readonly [string, string]>} */
export const removedPages = [
  ...cut.map(([name, to]) => [`/docs/${oldHome[name]}/${name}`, to]),
  ...cut.map(([name, to]) => [`/docs/developers/${name}`, to]),
  ["/docs/developers", "/docs"],
  ...moved,
  ...dropped,
];

/** The redirects for next.config.mjs: the page and its `.md` copy. */
export function removedPageRedirects() {
  return removedPages.flatMap(([source, destination]) => [
    { destination, permanent: true, source },
    {
      destination: `${destination}.md`,
      permanent: true,
      source: `${source}.md`,
    },
  ]);
}
