"use client";

import "../index.css";
import "@/components/landing/site/tokens.css";
import "@/components/landing/site/base.css";
import { Geist_Mono } from "next/font/google";
import { useEffect } from "react";
import { ErrorReference, useErrorId } from "@/components/error-reference";
import { stageFonts } from "@/components/landing/fonts";
import { HouseHead } from "@/components/landing/site/house-notes";
import { useHouseLights } from "@/components/landing/site/use-house-lights";
import { reportClientError } from "@/lib/error-report";

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  preload: false,
});

const EMAIL = "hello@amajor.ai";

/**
 * Shown when the site's root itself failed, so it draws its own page in
 * the site's faces and colours, without the nav and footer.
 */
export default function GlobalError({
  error,
  reset,
  retry,
}: {
  error: Error & { digest?: string };
  reset?: () => void;
  retry?: () => void;
}) {
  const errorId = useErrorId(error);
  const lights = useHouseLights();

  useEffect(() => {
    if (errorId) {
      reportClientError({ error, errorId, kind: "render" });
    }
  }, [error, errorId]);

  return (
    <html className={geistMono.variable} lang="en" suppressHydrationWarning>
      <body className="antialiased">
        <title>Something went wrong | Backstage</title>
        <div
          className={`${stageFonts} bh`}
          data-theme={lights.theme ?? undefined}
        >
          <main id="main">
            <HouseHead
              eyebrow="Something went wrong"
              lead={
                <>
                  <p>
                    Try again. If it keeps happening, copy the details below
                    and email them to <a href={`mailto:${EMAIL}`}>{EMAIL}</a>.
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
                  </div>
                  <ErrorReference errorId={errorId} />
                </>
              }
              title={
                <>
                  The site <em>hit a problem.</em>
                </>
              }
            />
          </main>
        </div>
      </body>
    </html>
  );
}
