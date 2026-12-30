import { remarkMdxMermaid } from "fumadocs-core/mdx-plugins";
import { remarkBlockId } from "fumadocs-core/mdx-plugins/remark-block-id";
import {
  defineConfig,
  defineDocs,
  frontmatterSchema,
  metaSchema,
} from "fumadocs-mdx/config";
import lastModified from "fumadocs-mdx/plugins/last-modified";

import { createDateLookup } from "./src/lib/content-history";
import { createContentTimestampReader } from "./src/lib/content-timestamps";

// The date of a page's last commit: from Git in a clone with its full history,
// else from the committed content-timestamps.json (the Docker image has no
// .git). A page missing from both gets no date, never the file copy time.
const getLastModified = createContentTimestampReader(
  createDateLookup(process.cwd())
);

// You can customise Zod schemas for frontmatter and `meta.json` here
// see https://fumadocs.dev/docs/mdx/collections
export const docs = defineDocs({
  dir: "content/docs",
  docs: {
    schema: frontmatterSchema,
    postprocess: {
      includeProcessedMarkdown: true,
    },
  },
  meta: {
    schema: metaSchema,
  },
});

export default defineConfig({
  plugins: [lastModified({ versionControl: getLastModified })],
  mdxOptions: {
    // Remote images are still sized at build time, but a slow or failed
    // fetch no longer fails the whole docs build.
    remarkImageOptions: { external: { timeout: 15_000 }, onError: "ignore" },
    // Search reads the text inside a component, never its tag: a link card
    // used to show up in the results as raw `<Card title="..." />` code.
    remarkStructureOptions: { mdxTypes: () => false },
    // ```mermaid code blocks become the <Mermaid> client component, and every
    // paragraph, image and list item gets a stable id and
    // data-block="feedback", so a link or a feedback form can point at it.
    remarkPlugins: [
      remarkMdxMermaid,
      [remarkBlockId, { addDataAttribute: "feedback" }],
    ],
  },
});
