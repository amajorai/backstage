"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ErrorReference, useErrorId } from "@/components/error-reference";
import { HouseHead } from "@/components/landing/site/house-notes";
import { SiteFrame } from "@/components/landing/site/site-frame";
import { reportClientError } from "@/lib/error-report";

const EMAIL = "hello@amajor.ai";

/**
 * A page that failed to draw. It wears the site frame like the 404 page;
 * the visitor can try again, and copy the error id to send it on.
 */
export default function PageError({
  error,
  reset,
  retry,
}: {
  error: Error & { digest?: string };
  reset?: () => void;
  retry?: () => void;
}) {
  const errorId = useErrorId(error);

  useEffect(() => {
    if (errorId) {
      reportClientError({ error, errorId, kind: "render" });
    }
  }, [error, errorId]);

  return (
    <SiteFrame cta={{ href: "/download", label: "Download" }}>
      <HouseHead
        eyebrow="Something went wrong"
        lead={
          <>
            <p>
              Try again. If it keeps happening, copy the details below and
              email them to <a href={`mailto:${EMAIL}`}>{EMAIL}</a>.
            </p>
            <div className="bh-cta-row">
              <button
                className="bh-btn"
                data-look="ink"
                onClick={() => (retry ?? reset)?.()}
                type="button"
              >
                Try again
              </button>
              <Link className="bh-btn" href="/">
                Go to the home page
              </Link>
            </div>
            <ErrorReference errorId={errorId} />
          </>
        }
        title={
          <>
            This page <em>hit a problem.</em>
          </>
        }
      />
    </SiteFrame>
  );
}
