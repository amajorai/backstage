import Link, { type LinkProps } from "fumadocs-core/link";
import { Accordion, Accordions } from "fumadocs-ui/components/accordion";
import { Step, Steps } from "fumadocs-ui/components/steps";
import { Tab } from "fumadocs-ui/components/tabs";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { Anatomy } from "@/components/anatomy";
import { DownloadFile, Downloads } from "@/components/download-file";
import { Mermaid } from "@/components/mermaid";
import { RememberedTabs } from "@/components/remembered-tabs";
import { isOwnSite } from "@/lib/shared";

/** A link in a docs page. Our own sites and email stay in this tab. */
export function DocsLink({ external, ...props }: LinkProps) {
  const sameTab = isOwnSite(props.href) || props.href?.startsWith("mailto:");
  return <Link {...props} external={sameTab ? false : external} />;
}

/** Components every docs page can use without an import. */
export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return {
    ...defaultMdxComponents,
    a: DocsLink,
    Accordion,
    Accordions,
    Anatomy,
    DownloadFile,
    Downloads,
    Mermaid,
    Step,
    Steps,
    Tab,
    // Windows, macOS or Linux: the pick is kept across pages and visits.
    Tabs: RememberedTabs,
    ...components,
  };
}
