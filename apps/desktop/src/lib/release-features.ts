// The one build-time list of features this build ships. Every gate for these
// features reads it: a feature set to false here leaves no button, shortcut,
// menu item, command or settings section in the app, and because the values
// are constants the bundler drops the code behind them.
//
// There is no runtime switch for these. A feature that is in the release is
// on for everyone, or has its own plainly named setting (the MCP bridge has
// one, off by default). Change a value only with the work that finishes or
// removes the feature.

export const RELEASE_FEATURES = {
  /**
   * The assistant chat panel, its title bar button and the ACP agents list.
   * Left out of 2.0.10: with no agent set up the panel is a dead end, an ACP
   * agent gets no Backstage tools while the MCP bridge is off (the default)
   * and its permission requests are refused without asking, and Stop does
   * not stop a running agent.
   */
  assistant: false,
  /**
   * Generate Carousel in the image editor: toolbar button and the G key.
   * Left out of 2.0.10: template mode writes over the open page and adds the
   * new pages in reverse order, failures point to a console the user does
   * not have, and an empty answer is reported as "Generated 0 slides".
   */
  carouselGenerator: false,
  /** Semantic search in the gallery and its section in Settings > AI. */
  semanticSearch: true,
  /** Settings > MCP bridge. The bridge itself stays off until switched on. */
  mcpBridge: true,
} as const satisfies Record<string, boolean>;

export type ReleaseFeature = keyof typeof RELEASE_FEATURES;

export type ReleaseFeatureList = Readonly<Record<ReleaseFeature, boolean>>;
