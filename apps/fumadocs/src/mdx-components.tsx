import { Accordion, Accordions } from "fumadocs-ui/components/accordion";
import { Step, Steps } from "fumadocs-ui/components/steps";
import { Tab, Tabs } from "fumadocs-ui/components/tabs";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { Anatomy } from "@/components/anatomy";
import { Mermaid } from "@/components/mermaid";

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
    Tabs,
    ...components,
  };
}
