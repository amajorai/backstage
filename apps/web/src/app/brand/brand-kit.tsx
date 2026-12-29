"use client";

import { DownloadButton } from "@repo/ui/download-button";
import {
  Character,
  type Placement,
  Scene,
} from "@/components/landing/site/cast";
import { BackstageMark } from "@/components/landing/site/icons";
import { download as playDownload } from "@/lib/sounds";
import { ColourSection, TypeSection } from "./brand-colour";
import { CastSection, LogoSection } from "./brand-logo";
import { RulesSection } from "./brand-rules";
import { CONTACT, KIT } from "./kit";

/** The main action of the page: the whole kit as one ZIP. */
export function KitButton() {
  return (
    <div className="bk-get">
      <DownloadButton
        className="bh-btn"
        data-look="ink"
        download
        href={KIT.href}
        note={`ZIP, ${KIT.note}`}
        noteClassName="bk-get-note"
        onClick={playDownload}
      >
        Download the kit
      </DownloadButton>
    </div>
  );
}

// The head: the logo on a floor of its own, with the cast around it.
const STAGE: Placement[] = [
  { name: "disk", size: "74%", x: 50, y: 48 },
  { name: "disk", size: "30%", x: 86, y: 82 },
  { name: "disk", size: "22%", x: 10, y: 16 },
  { name: "rec", size: "30%", x: 85, y: 74, rot: 6, delay: 0.4 },
  { name: "bot", size: "22%", x: 12, y: 84, delay: 1.1 },
  { name: "star", size: "11%", x: 10, y: 15, rot: -10, delay: 0.8 },
  { name: "star", size: "6%", x: 78, y: 6, rot: 12, delay: 1.9 },
  { name: "heart", size: "12%", x: 92, y: 30, rot: 10, delay: 0.2 },
  { name: "token", size: "13%", x: 30, y: 6, rot: -12, delay: 1.4 },
  { name: "lens", size: "13%", x: 58, y: 94, rot: -8, delay: 0.6 },
  { name: "dot", size: "5%", x: 4, y: 52, delay: 1.2 },
  { name: "ring", size: "7%", x: 96, y: 54, delay: 0.5 },
];

export function BrandStage() {
  return (
    <div aria-hidden="true" className="bk-stage">
      <Scene className="bk-stage-scene" items={STAGE} />
      <span className="bk-stage-mark">
        <BackstageMark size={256} />
      </span>
    </div>
  );
}

function LastCall() {
  return (
    <section className="bk-last">
      <div className="bh-wrap">
        <div className="bk-set">
          <span className="bk-set-blob" data-n="1" />
          <span className="bk-set-blob" data-n="2" />
          <span className="bk-set-blob" data-n="3" />
          <Character className="bk-set-peek" name="frame" />
          <h2 className="bh-display bh-h2">Take the whole kit.</h2>
          <p>The logo, the cast, the colours and a short guide, in one ZIP.</p>
          <KitButton />
          <p className="bk-set-ask">
            Need something that isn't here? Write to{" "}
            <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
          </p>
        </div>
      </div>
    </section>
  );
}

/** Everything under the head of the brand page. */
export function BrandKit() {
  return (
    <>
      <LogoSection />
      <CastSection />
      <ColourSection />
      <TypeSection />
      <RulesSection />
      <LastCall />
    </>
  );
}
