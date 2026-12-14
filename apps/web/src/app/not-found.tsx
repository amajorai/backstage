import type { Metadata } from "next";
import Link from "next/link";
import { DOCS_URL } from "@/components/landing/content";
import { HouseHead } from "@/components/landing/site/house-notes";
import { SiteFrame } from "@/components/landing/site/site-frame";
import { NotFoundReference } from "@/components/not-found-reference";

export const metadata: Metadata = { title: "Page not found" };

/**
 * Any address the site does not have. It wears the site frame, so the nav
 * and footer are there, and offers the pages people usually came for.
 */
export default function NotFound() {
  return (
    <SiteFrame cta={{ href: "/download", label: "Download" }}>
      <HouseHead
        eyebrow="Error 404"
        lead={
          <>
            <p>
              The link may be old or have a typo. The app, the download and the
              docs are all still here.
            </p>
            <div className="bh-cta-row">
              <Link className="bh-btn" data-look="ink" href="/">
                Go to the home page
              </Link>
              <Link className="bh-btn" href="/download">
                Download Backstage
              </Link>
              <a className="bh-btn" href={DOCS_URL}>
                Read the docs
              </a>
            </div>
            <NotFoundReference />
          </>
        }
        title={
          <>
            There is no page <em>at this address.</em>
          </>
        }
      />
    </SiteFrame>
  );
}
