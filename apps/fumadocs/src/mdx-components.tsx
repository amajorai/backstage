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

/** A comment in the page's HTML, which React has no element for. */
function HtmlComment({ text }: { text: "/email_off" | "email_off" }) {
  return (
    <span
      // biome-ignore lint/security/noDangerouslySetInnerHtml: one of two fixed words
      dangerouslySetInnerHTML={{ __html: `<!--${text}-->` }}
      hidden
    />
  );
}

/** A link in a docs page. Our own sites and email stay in this tab. */
export function DocsLink({ external, ...props }: LinkProps) {
  if (props.href?.startsWith("mailto:")) {
    // Cloudflare, in front of the docs, hides email addresses and adds a
    // script that holds the page up to show them again. These comments tell
    // it to leave the address between them alone.
    return (
      <>
        <HtmlComment text="email_off" />
        <Link {...props} external={false} />
        <HtmlComment text="/email_off" />
      </>
    );
  }
  return (
    <Link {...props} external={isOwnSite(props.href) ? false : external} />
  );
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
