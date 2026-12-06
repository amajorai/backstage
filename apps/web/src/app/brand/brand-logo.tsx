import type { CSSProperties } from "react";
import { Character } from "@/components/landing/site/cast";
import { Reveal } from "@/components/landing/site/reveal";
import { Files, SectionHead } from "./brand-bits";
import { APP_ICON, CAST, castFiles, LOCKUPS, MARK, MARK_SMALL } from "./kit";

export function LogoSection() {
  return (
    <section className="bk-section" id="logo">
      <div className="bh-wrap">
        <SectionHead
          eyebrow="The logo"
          lead="A curtain drawn aside, and the record light behind it. Together they make the b of Backstage. Two solid pieces in one colour, so it reads at any size and sits well next to the cast."
          title={
            <>
              One mark, <em>three drawings.</em>
            </>
          }
        />
        <Reveal>
          <ul className="bk-grid" data-cols="3">
            <li className="bk-card">
              <div
                className="bk-art"
                style={{ "--floor": "var(--c-yellow)" } as CSSProperties}
              >
                {/* biome-ignore lint/performance/noImgElement: the kit file itself, so the page shows what you download */}
                <img
                  alt=""
                  className="bk-mark"
                  height={128}
                  src={MARK.src}
                  width={128}
                />
              </div>
              <h3>The mark</h3>
              <p>No tile, in black or in white. Use this one first.</p>
              <Files files={MARK.files} what="the mark" />
            </li>
            <li className="bk-card">
              <div
                className="bk-art"
                style={{ "--floor": "var(--c-pink)" } as CSSProperties}
              >
                {/* biome-ignore lint/performance/noImgElement: the kit file itself */}
                <img
                  alt=""
                  className="bk-mark"
                  height={128}
                  src={APP_ICON.src}
                  width={128}
                />
              </div>
              <h3>App icon</h3>
              <p>
                In white on its black tile, rounded or square, for app stores
                and avatars.
              </p>
              <Files files={APP_ICON.files} what="the app icon" />
            </li>
            <li className="bk-card">
              <div
                className="bk-art"
                style={{ "--floor": "var(--c-blue)" } as CSSProperties}
              >
                <div className="bk-sizes">
                  {[48, 32, 24, 16].map((size) => (
                    <span key={size}>
                      {/* biome-ignore lint/performance/noImgElement: the kit file itself */}
                      <img
                        alt=""
                        height={size}
                        src={size > 32 ? APP_ICON.src : MARK_SMALL.src}
                        width={size}
                      />
                      <small>{size}</small>
                    </span>
                  ))}
                </div>
              </div>
              <h3>Small</h3>
              <p>
                A second cut for 32 pixels and under, with a wider gap, so the b
                still reads.
              </p>
              <Files files={MARK_SMALL.files} what="the small mark" />
            </li>
          </ul>
        </Reveal>

        <Reveal>
          <div className="bk-tray">
            {LOCKUPS.map((lockup) => (
              <div className="bk-lockup" data-on={lockup.on} key={lockup.on}>
                <div className="bk-lockup-art">
                  {/* biome-ignore lint/performance/noImgElement: the kit file itself */}
                  <img alt="" height={120} src={lockup.src} width={523} />
                </div>
                <div className="bk-lockup-foot">
                  <div>
                    <h3>{lockup.title}</h3>
                    <p>The mark with the name beside it.</p>
                  </div>
                  <Files
                    files={lockup.files}
                    what={`the logo for ${lockup.on} backgrounds`}
                  />
                </div>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

export function CastSection() {
  return (
    <section className="bk-section bk-band" id="cast">
      <div className="bh-wrap">
        <SectionHead
          eyebrow="The cast"
          lead="Four characters, one for each part of the app. They are free to use alongside the logo. Press one and it hops."
          title={
            <>
              Rec, Clip, <em>Frame and Bot.</em>
            </>
          }
        />
        <Reveal>
          <ul className="bk-grid" data-cols="4">
            {CAST.map((member, index) => (
              <li className="bk-card" key={member.name}>
                <div
                  className="bk-art"
                  style={{ "--floor": member.floor } as CSSProperties}
                >
                  <Character
                    name={member.name}
                    style={{ "--delay": `${index * 0.7}s` } as CSSProperties}
                  />
                </div>
                <h3>{member.title}</h3>
                <p>{member.part}</p>
                <Files files={castFiles(member.name)} what={member.title} />
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
