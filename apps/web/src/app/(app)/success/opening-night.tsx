"use client";

import { useMotionValueEvent, useSpring } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Curtains, Valance } from "@/components/landing/hero";
import {
  CurtainMark,
  useMediaQuery,
  usePrefersReducedMotion,
} from "@/components/landing/kit";
import { click as playClick, download as playDownload } from "@/lib/sounds";

const STEPS = [
  {
    title: "Download the app",
    body: "Get the installer for Windows, macOS or Linux, and run it.",
  },
  {
    title: "Find your license key",
    // TODO(owner): link the Polar customer portal here once the web app has
    // its URL (the desktop app builds it from VITE_POLAR_ORG_SLUG).
    body: "Polar emails you a receipt with a link to your customer portal. Your license key is waiting there.",
  },
  {
    title: "Open Backstage and paste it",
    body: "Choose I already have a key, paste it in, and the stage is yours.",
  },
] as const;

/**
 * After checkout: the curtains part on a ticket with the checkout ID on its
 * stub, then a call sheet with what to do next.
 */
export function OpeningNight({ checkoutId }: { checkoutId?: string }) {
  const reduced = usePrefersReducedMotion();
  const narrow = useMediaQuery("(max-width: 720px)");
  const progress = useSpring(0, { stiffness: 40, damping: 13 });
  // Behind the curtains until they are nearly open, then in front of them,
  // so the tied-back cloth never hides the ticket on a small screen.
  const [revealed, setRevealed] = useState(false);

  useMotionValueEvent(progress, "change", (p) => {
    if (p > 0.85) {
      setRevealed(true);
    }
  });

  useEffect(() => {
    if (reduced) {
      progress.jump(1);
      setRevealed(true);
      return;
    }
    const id = window.setTimeout(() => progress.set(1), 450);
    return () => window.clearTimeout(id);
  }, [reduced, progress]);

  return (
    <>
      <section
        className="sx-stage bs-on-stage"
        data-revealed={revealed ? "" : undefined}
      >
        <noscript>
          <style>{".sx-stage .bs-curtain{display:none}"}</style>
        </noscript>
        <div aria-hidden="true" className="bs-backdrop" />
        <div aria-hidden="true" className="bs-floor" />
        <div aria-hidden="true" className="sx-spot" />

        <div className="sx-copy">
          <span className="bs-label sd-kicker">Box office</span>
          <h1 className="bs-display">
            You're in. <em>Welcome backstage.</em>
          </h1>
          <p className="sx-sub">
            Your ticket is booked and it is yours to keep. Polar is sending your
            receipt now.
          </p>
        </div>

        <div className="sx-ticket">
          <div className="sx-ticket-main">
            <span aria-hidden="true" className="bs-ticket-foil" />
            <div className="sx-ticket-body">
              <div className="bs-label bs-ticket-kicker">
                <span>A Major presents</span>
                <span>Admit one</span>
              </div>
              <p className="bs-display sx-ticket-title">Backstage Lifetime</p>
              <dl className="sx-seat">
                <div>
                  <dt className="bs-label">Row</dt>
                  <dd>Yours</dd>
                </div>
                <div>
                  <dt className="bs-label">Seat</dt>
                  <dd>For good</dd>
                </div>
                <div>
                  <dt className="bs-label">Updates</dt>
                  <dd>One year</dd>
                </div>
              </dl>
            </div>
          </div>
          <div className="sx-ticket-stub">
            <span className="sx-stub-mark">
              <CurtainMark size={34} />
            </span>
            <span className="bs-label bs-admit">Admit one</span>
            {checkoutId && (
              <p className="sx-stub-id">
                <span className="bs-label">Checkout ID</span>
                <span className="sx-stub-no">{checkoutId}</span>
              </p>
            )}
          </div>
        </div>

        <Curtains narrow={narrow} progress={progress} />
        <Valance />
      </section>

      <section className="sx-next">
        <div className="bs-wrap">
          <div className="sd-first-head">
            <span className="bs-label sd-kicker">Call sheet</span>
            <h2 className="bs-display">
              Three steps to <em>opening night.</em>
            </h2>
          </div>
          <ol className="sx-steps">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <span aria-hidden="true" className="bs-display sx-step-no">
                  {index + 1}
                </span>
                <h3 className="bs-display">{step.title}</h3>
                <p>{step.body}</p>
                {index === 0 && (
                  <Link
                    className="bs-btn bs-btn-primary"
                    href="/download"
                    onClick={playDownload}
                  >
                    Go to the stage door
                  </Link>
                )}
              </li>
            ))}
          </ol>
          <p className="sd-note">
            A question, or changed your mind? Email{" "}
            <a href="mailto:hello@amajor.ai" onClick={playClick}>
              hello@amajor.ai
            </a>
            . You have 30 days to ask for a refund.
          </p>
        </div>
      </section>
    </>
  );
}
