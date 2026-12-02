import "./promises.css";
import { type CastName, Character } from "../site/cast";
import { Reveal } from "../site/reveal";

const PROMISES: { body: string; cast: CastName; title: string }[] = [
  {
    cast: "rec",
    title: "Your footage stays home",
    body: "Recording, editing, cut-outs and export happen on your machine. It works offline, and nothing is uploaded to us.",
  },
  {
    cast: "clip",
    title: "Pay once",
    body: "No subscription, no seat counting and no credits meter. Use it on every computer you own.",
  },
  {
    cast: "bot",
    title: "Bring your own key",
    body: "AI features run on your own key at the provider's price, with nothing added on top.",
  },
  {
    cast: "frame",
    title: "Open source",
    body: "The code is public under AGPL-3.0. If we ever stop, your copy keeps running and anyone can build it.",
  },
];

/** The four things most apps bury in the fine print, one per character. */
export function Promises() {
  return (
    <section className="bh-section bh-promises-sec" id="promises">
      <div className="bh-wrap">
        <Reveal>
          <h2 className="bh-display bh-h2 bh-promises-title">
            The fine print, <em>in large print.</em>
          </h2>
        </Reveal>
        <ul className="bh-promises">
          {PROMISES.map((promise, i) => (
            <li key={promise.title}>
              <Reveal delay={i * 80}>
                <Character className="bh-promise-cast" name={promise.cast} />
                <h3 className="bh-promise-title">{promise.title}</h3>
                <p>{promise.body}</p>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
