import Link, { type LinkProps } from "fumadocs-core/link";
import { Accordion, Accordions } from "fumadocs-ui/components/accordion";
import { Step, Steps } from "fumadocs-ui/components/steps";
import { Tab } from "fumadocs-ui/components/tabs";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { Anatomy } from "@/components/anatomy";
import { Mermaid } from "@/components/mermaid";
import { RememberedTabs } from "@/components/remembered-tabs";
import { isOwnSite } from "@/lib/shared";

/** A link in a docs page. Links to our own sites stay in this tab. */
function DocsLink({ external, ...props }: LinkProps) {
  const sameTab = isOwnSite(props.href);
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
    Mermaid,
    Step,
    Steps,
    Tab,
    // Windows, macOS or Linux: the pick is kept across pages and visits.
    Tabs: RememberedTabs,
    ...components,
  };
}
