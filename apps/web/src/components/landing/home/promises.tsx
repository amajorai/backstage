import "./promises.css";
import { Reveal } from "../site/reveal";

const PROMISES = [
  {
    title: "Your footage stays home.",
    body: "Recording, editing, cut-outs and export happen on your machine. It works offline, and nothing is uploaded to us.",
  },
  {
    title: "Pay once.",
    body: "No subscription, no seat counting and no credits meter. Use it on every computer you own.",
  },
  {
    title: "Bring your own key.",
    body: "AI features run on your own key at the provider's price, with nothing added on top.",
  },
  {
    title: "Open source.",
    body: "The code is public under AGPL-3.0. If we ever stop, your copy keeps running and anyone can build it.",
  },
];

/** The four things most apps bury in the fine print. */
export function Promises() {
  return (
    <section className="bh-section" id="promises">
      <div className="bh-wrap">
        <Reveal>
          <h2 className="bh-display bh-h2 bh-promises-title">
            The fine print, in large print.
          </h2>
        </Reveal>
        <ul className="bh-promises">
          {PROMISES.map((promise, i) => (
            <li key={promise.title}>
              <Reveal delay={i * 80}>
                <h3 className="bh-display bh-h3">{promise.title}</h3>
                <p>{promise.body}</p>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
