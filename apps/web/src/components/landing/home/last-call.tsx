import "./last-call.css";
import { CtaRow } from "./cta";

/** The closing curtain: one more line and the two ways in. */
export function LastCall({ onDownload }: { onDownload: () => void }) {
  return (
    <section className="bh-last bh-velvet bh-on-velvet">
      <div className="bh-wrap bh-last-inner">
        <h2 className="bh-display bh-last-title">
          Make the next one backstage.
        </h2>
        <CtaRow onDownload={onDownload} />
      </div>
    </section>
  );
}
