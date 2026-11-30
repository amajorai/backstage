import "./pricing.css";
import { LIST_PRICE, PRICE } from "../content";
import { Reveal } from "../site/reveal";
import { CtaRow } from "./cta";

const INCLUDED = [
  "Recorder, video editor, image editor and agent tools",
  "Mac, Windows and Linux",
  "One year of updates, then keep what you have",
  "Every device you personally use",
  "Email support from the people who made it",
  "30-day refunds, no questions",
];

/** The one price, printed on a velvet ticket with a tear-off stub. */
export function Pricing({ onDownload }: { onDownload: () => void }) {
  return (
    <section className="bh-section" id="pricing">
      <div className="bh-wrap">
        <Reveal className="bh-pricing-head">
          <span className="bh-eyebrow">Pricing</span>
          <h2 className="bh-display bh-h2">One ticket. Every tool.</h2>
        </Reveal>
        <Reveal delay={100}>
          <div className="bh-ticket bh-velvet bh-on-velvet">
            <div className="bh-ticket-main">
              <p className="bh-eyebrow">Backstage Lifetime</p>
              <p className="bh-ticket-price">
                <span className="bh-display">${PRICE}</span>
                <span className="bh-ticket-was">
                  <s>${LIST_PRICE}</s>
                  <span>once, launch price</span>
                </span>
              </p>
              <ul className="bh-ticket-list">
                {INCLUDED.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="bh-ticket-stub">
              <CtaRow
                downloadLabel="Try it free first"
                onDownload={onDownload}
              />
              <small>
                Paid in USD through Polar. No renewal and no card kept on file.
              </small>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
