import { remarkMdxFiles, remarkMdxMermaid } from "fumadocs-core/mdx-plugins";
import { defineConfig } from "fumadocs-mdx/config";

// The docs collection is declared with the macro API in src/lib/source.ts.
// This file only holds the global MDX options.
export default defineConfig({
  mdxOptions: {
    remarkPlugins: [
      // ```mermaid code blocks become the <Mermaid> client component.
      remarkMdxMermaid,
      // ```files code blocks (an ASCII tree) become the <Files> component.
      remarkMdxFiles,
    ],
  },
});
