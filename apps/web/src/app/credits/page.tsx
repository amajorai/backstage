import type { CSSProperties } from "react";
import { JsonLd } from "@/components/json-ld";
import { GITHUB_URL } from "@/components/landing/content";
import { BillingList, HouseHead } from "@/components/landing/site/house-notes";
import { SiteFrame } from "@/components/landing/site/site-frame";
import { pageJsonLd } from "@/lib/json-ld";
import { pageMetadata } from "@/lib/page-metadata";
import { sitePage } from "@/lib/site-pages";
import { APP_LIBRARIES, LEADS, SITE_LIBRARIES, TOOLS, TYPEFACES } from "./cast";
import "./credits.css";

const PAGE = sitePage("/credits");

export const metadata = pageMetadata(PAGE);

const outside = { rel: "noopener", target: "_blank" } as const;

/** The curtain call: the leads take a bow on the lip of the stage. */
function CurtainCall() {
  return (
    <ol className="bh-wrap cr-line">
      {LEADS.map((lead, index) => (
        <li
          className="cr-bow"
          key={lead.slug}
          style={{ "--i": index } as CSSProperties}
        >
          <a className="cr-bow-card" href={`#${lead.slug}`}>
            <span className="bh-sign cr-bow-role">{lead.role}</span>
            <span className="cr-bow-name">{lead.name}</span>
            <span className="cr-bow-by">{lead.by}</span>
          </a>
        </li>
      ))}
    </ol>
  );
}

export default function CreditsPage() {
  return (
    <SiteFrame cta={{ href: "/download", label: "Download" }}>
      <JsonLd data={pageJsonLd(PAGE)} />
      <HouseHead
        eyebrow="Curtain call"
        lead={
          <p>
            Backstage stands on open models and open-source code. Here is who
            made them, and the licenses they come under.
          </p>
        }
        title={
          <>
            Credits, <em>with thanks.</em>
          </>
        }
      >
        <CurtainCall />
      </HouseHead>

      <section className="cr-section">
        <div className="bh-wrap">
          <span className="bh-eyebrow">Featuring</span>
          <h2 className="bh-display bh-h2 cr-title">
            The models in <em>the local AI.</em>
          </h2>
          <div className="cr-lead-grid">
            {LEADS.map((lead) => (
              <article className="cr-lead" id={lead.slug} key={lead.slug}>
                <span className="bh-sign cr-lead-role">{lead.role}</span>
                <h3 className="bh-display bh-h3">{lead.name}</h3>
                <p className="cr-lead-by">by {lead.by}</p>
                <p>{lead.part}</p>
                {lead.note ? <p className="cr-lead-note">{lead.note}</p> : null}
                <div className="cr-lead-foot">
                  <a
                    className="cr-license"
                    href={lead.license.url}
                    {...outside}
                  >
                    {lead.license.name}
                  </a>
                  {lead.links.map((link) => (
                    <a href={link.url} key={link.url} {...outside}>
                      {link.label}
                    </a>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="cr-section cr-company">
        <div className="bh-wrap">
          <span className="bh-eyebrow">The company</span>
          <h2 className="bh-display bh-h2 cr-title">
            Open source, <em>front to back.</em>
          </h2>
          <p className="bh-lead cr-company-lead">
            The main libraries in the app and on this site. Every package keeps
            its own license file in the source.
          </p>
          <div className="cr-programme">
            <BillingList items={APP_LIBRARIES} title="In the app" />
            <div className="cr-programme-side">
              <BillingList items={TOOLS} title="Tools the app downloads" />
              <BillingList items={SITE_LIBRARIES} title="On this site" />
              <BillingList items={TYPEFACES} title="Typefaces" />
            </div>
          </div>
          <p className="cr-own">
            Backstage itself is open source under the{" "}
            <a href={`${GITHUB_URL}/blob/master/LICENSE`} {...outside}>
              GNU Affero General Public License 3.0
            </a>
            . The full list of packages, with every license, is in{" "}
            <a href={GITHUB_URL} {...outside}>
              the source on GitHub
            </a>
            .
          </p>
        </div>
      </section>
    </SiteFrame>
  );
}
