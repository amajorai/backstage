import type { Metadata } from "next";
import Link from "next/link";
import { DOCS_URL } from "@/components/landing/content";
import { BackstageMark } from "@/components/landing/site/icons";

export const metadata: Metadata = { title: "You're in" };

const STEPS = [
  {
    title: "Download the app",
    body: "Get the installer for Windows, macOS or Linux, and run it.",
  },
  {
    title: "Find your license key",
    body: "Polar emails you a receipt with a link to your customer portal. Your license key is waiting there.",
  },
  {
    title: "Open Backstage and paste it",
    body: "Choose I already have a key, paste it in, and the stage is yours.",
  },
] as const;

/**
 * After checkout: a ticket with the checkout number on its stub, then the
 * call sheet for the first night.
 */
export default async function SuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout_id?: string }>;
}) {
  const { checkout_id: checkoutId } = await searchParams;

  return (
    <>
      <section className="ac-opening bh-velvet bh-on-velvet">
        <span aria-hidden="true" className="ac-opening-spot" />
        <div className="bh-wrap ac-opening-grid">
          <div>
            <span className="bh-eyebrow">Box office</span>
            <h1 className="bh-display ac-title">
              You're in. <em>Welcome backstage.</em>
            </h1>
            <p className="bh-lead ac-opening-lead">
              Your ticket is booked and it is yours to keep. Polar is sending
              your receipt now.
            </p>
            <div className="bh-cta-row ac-opening-cta">
              <Link className="bh-btn" data-look="cream" href="/download">
                Download Backstage
              </Link>
              <Link className="bh-btn" data-look="quiet" href="/dashboard">
                Your account
              </Link>
            </div>
          </div>

          <div aria-label="Your ticket" className="ac-ticket" role="img">
            <div className="ac-ticket-main">
              <span className="bh-sign ac-ticket-kind">
                Admit one, for good
              </span>
              <span className="ac-ticket-mark">
                <BackstageMark size={56} />
              </span>
              <strong className="bh-display">Backstage</strong>
              <span className="ac-ticket-seat">
                Every show, on every computer you own
              </span>
            </div>
            <div className="ac-ticket-stub">
              <span className="bh-sign">No.</span>
              <span className="ac-ticket-no">
                {checkoutId ? checkoutId.slice(-8).toUpperCase() : "BOOKED"}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="ac-sheet-wrap">
        <div className="bh-wrap">
          <span className="bh-eyebrow">Call sheet</span>
          <h2 className="bh-display bh-h3">Your first night, in three cues.</h2>
          <ol className="ac-cues">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <span className="bh-display ac-cue-no">{index + 1}</span>
                <strong>{step.title}</strong>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
          <div className="bh-cta-row ac-sheet-more">
            <a className="bh-btn" href={`${DOCS_URL}/docs/get-started/install`}>
              Read the install guide
            </a>
            <a
              className="bh-btn"
              href={`${DOCS_URL}/docs/get-started/quickstart`}
            >
              Make your first video
            </a>
          </div>
          {checkoutId ? (
            <p className="ac-checkout">
              Checkout reference <span>{checkoutId}</span>. Quote it if you ever
              write to us at{" "}
              <a href="mailto:hello@amajor.ai">hello@amajor.ai</a>.
            </p>
          ) : null}
        </div>
      </section>
    </>
  );
}
