import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { remarkMdxMermaid } from "fumadocs-core/mdx-plugins";
import { remarkBlockId } from "fumadocs-core/mdx-plugins/remark-block-id";
import {
  defineConfig,
  defineDocs,
  frontmatterSchema,
  metaSchema,
} from "fumadocs-mdx/config";
import lastModified from "fumadocs-mdx/plugins/last-modified";

import { createContentTimestampReader } from "./src/lib/content-timestamps";

const execFileAsync = promisify(execFile);

// The date of a page's last commit. A build without git history (a shallow
// or copied checkout) leaves it unset instead of using the file copy time.
const getLastModified = createContentTimestampReader(async (filePath) => {
  const cwd = process.cwd();
  const { stdout } = await execFileAsync(
    "git",
    ["log", "-1", "--format=%aI", "--", path.relative(cwd, filePath)],
    { cwd, encoding: "utf8", timeout: 10_000 }
  );
  return stdout;
});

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
    // ```mermaid code blocks become the <Mermaid> client component, and every
    // paragraph, image and list item gets a stable id and
    // data-block="feedback", so a link or a feedback form can point at it.
    remarkPlugins: [
      remarkMdxMermaid,
      [remarkBlockId, { addDataAttribute: "feedback" }],
    ],
  },
});
