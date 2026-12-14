import { Accordion, Accordions } from "fumadocs-ui/components/accordion";
import { Step, Steps } from "fumadocs-ui/components/steps";
import { Tab } from "fumadocs-ui/components/tabs";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { Anatomy } from "@/components/anatomy";
import { Mermaid } from "@/components/mermaid";
import { RememberedTabs } from "@/components/remembered-tabs";

/** Components every docs page can use without an import. */
export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return {
    ...defaultMdxComponents,
    Accordion,
    Accordions,
    Anatomy,
    Mermaid,
    Step,
    Steps,
    Tab,
    // Windows, macOS or Linux: the pick is kept across pages and visits.
    Tabs: RememberedTabs,
    ...components,
  };
}
