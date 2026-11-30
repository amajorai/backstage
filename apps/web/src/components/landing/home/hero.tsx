import "./hero.css";
import { CtaRow } from "./cta";
import { EditorWindow } from "./editor";

export function Hero({ onDownload }: { onDownload: () => void }) {
  return (
    <section className="bh-hero">
      <div aria-hidden="true" className="bh-hero-velvet bh-velvet" />
      <div className="bh-wrap bh-hero-copy bh-on-velvet">
        <p className="bh-eyebrow">
          Screen recorder, video editor and thumbnail maker
        </p>
        <h1 className="bh-display bh-hero-title">
          Every show is made backstage.
        </h1>
        <div className="bh-hero-side">
          <p className="bh-lead">
            Record your screen, edit the video and design the thumbnail in one
            desktop app. AI agents can drive it too. Your footage stays on your
            machine, and you pay once.
          </p>
          <CtaRow onDownload={onDownload} />
          <p className="bh-hero-meta">
            Mac, Windows and Linux. Open source. No subscription.
          </p>
        </div>
      </div>
      <div className="bh-wrap bh-hero-stage">
        <EditorWindow />
      </div>
    </section>
  );
}
