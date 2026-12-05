import { Reveal } from "@/components/landing/site/reveal";
import { SectionHead, Verdict } from "./brand-bits";
import { MARK } from "./kit";

const RULES = [
  {
    ok: true,
    look: "room",
    title: "Give it room",
    text: "Leave at least half the tile's width clear on every side.",
  },
  {
    ok: false,
    look: "stretch",
    title: "Don't stretch it",
    text: "Scale it evenly, so the tile stays square.",
  },
  {
    ok: false,
    look: "recolour",
    title: "Don't recolour it",
    text: "Keep the red, the cream and the ink as they are.",
  },
  {
    ok: false,
    look: "tilt",
    title: "Don't tilt or outline it",
    text: "Set it straight, with nothing drawn around it.",
  },
] as const;

const NAMES = [
  ["Backstage", true],
  ["BackStage", false],
  ["Back Stage", false],
  ["backstage", false],
] as const;

export function RulesSection() {
  return (
    <section className="bk-section" id="rules">
      <div className="bh-wrap">
        <SectionHead
          eyebrow="Using it"
          lead="Use the logo and the cast to write about Backstage, to link to it, or to show that you made something with it. Please don't use them in a way that suggests we made or back your product."
          title={
            <>
              Four short rules, <em>and a name.</em>
            </>
          }
        />
        <Reveal>
          <ul className="bk-grid" data-cols="4">
            {RULES.map((rule) => (
              <li className="bk-card bk-rule" key={rule.look}>
                <div className="bk-rule-art" data-look={rule.look}>
                  {/* biome-ignore lint/performance/noImgElement: the kit file itself */}
                  <img alt="" height={76} src={MARK.src} width={76} />
                  <Verdict ok={rule.ok} />
                </div>
                <h3>{rule.title}</h3>
                <p>{rule.text}</p>
              </li>
            ))}
          </ul>
          <div className="bk-name">
            <div>
              <h3>Write it as Backstage</h3>
              <p>One word, with a capital B.</p>
            </div>
            <ul>
              {NAMES.map(([name, ok]) => (
                <li data-ok={ok ? "" : undefined} key={name}>
                  <Verdict ok={ok} />
                  <span>{name}</span>
                  <span className="bk-sr">{ok ? "Right" : "Wrong"}</span>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
