"use client";

import { useEffect, useState } from "react";
import { SwapText } from "@/components/landing/site/motion";
import { Reveal } from "@/components/landing/site/reveal";
import { click as playClick } from "@/lib/sounds";
import { SectionHead } from "./brand-bits";
import { CAST_COLOURS, MAIN_COLOURS, TYPEFACES } from "./kit";

/** A colour you can press to copy its hex code. */
function Swatch({
  copied,
  hex,
  name,
  note,
  onCopy,
}: {
  copied: boolean;
  hex: string;
  name: string;
  note?: string;
  onCopy: (hex: string) => void;
}) {
  return (
    <button
      aria-label={`Copy ${name}, ${hex}`}
      className="bk-swatch"
      data-copied={copied ? "" : undefined}
      onClick={() => onCopy(hex)}
      type="button"
    >
      <span className="bk-swatch-chip" style={{ background: hex }} />
      <span className="bk-swatch-name">{name}</span>
      <span className="bk-swatch-hex">
        <SwapText>{copied ? "Copied" : hex}</SwapText>
      </span>
      {note ? <span className="bk-swatch-note">{note}</span> : null}
    </button>
  );
}

export function ColourSection() {
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(null), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = (hex: string) => {
    playClick();
    navigator.clipboard?.writeText(hex).then(
      () => setCopied(hex),
      () => setCopied(null)
    );
  };

  return (
    <section className="bk-section" id="colours">
      <div className="bh-wrap">
        <SectionHead
          eyebrow="Colours"
          lead="The logo is black or white. The site is set in ink on paper, and eight more colours come from the cast. Press a colour to copy its code."
          title={
            <>
              Bright, <em>on warm paper.</em>
            </>
          }
        />
        <Reveal>
          <div className="bk-swatches" data-size="main">
            {MAIN_COLOURS.map(([name, hex, note]) => (
              <Swatch
                copied={copied === hex}
                hex={hex}
                key={hex}
                name={name}
                note={note}
                onCopy={copy}
              />
            ))}
          </div>
          <div className="bk-swatches" data-size="cast">
            {CAST_COLOURS.map(([name, hex]) => (
              <Swatch
                copied={copied === hex}
                hex={hex}
                key={hex}
                name={name}
                onCopy={copy}
              />
            ))}
          </div>
        </Reveal>
        <span aria-live="polite" className="bk-sr">
          {copied ? `Copied ${copied}` : ""}
        </span>
      </div>
    </section>
  );
}

export function TypeSection() {
  return (
    <section className="bk-section bk-band" id="type">
      <div className="bh-wrap">
        <SectionHead
          eyebrow="Type"
          lead="Two typefaces, both open source and free on Google Fonts."
          title={
            <>
              One for headlines, <em>one for reading.</em>
            </>
          }
        />
        <Reveal>
          <div className="bk-grid" data-cols="2">
            {TYPEFACES.map((face) => (
              <article className="bk-card bk-type" key={face.name}>
                <span className="bk-type-use">{face.use}</span>
                <span
                  aria-hidden="true"
                  className="bk-type-aa"
                  data-face={face.face}
                >
                  Aa
                </span>
                <p className="bk-type-sample" data-face={face.face}>
                  {face.sample}
                </p>
                <div className="bk-type-foot">
                  <div>
                    <h3>{face.name}</h3>
                    <p>by {face.by}, SIL Open Font License</p>
                  </div>
                  <a
                    className="bk-file"
                    href={face.url}
                    rel="noopener"
                    target="_blank"
                  >
                    Google Fonts
                  </a>
                </div>
              </article>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
