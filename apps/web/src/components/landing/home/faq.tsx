"use client";

import { useState } from "react";
import "./faq.css";
import { click as playClick } from "@/lib/sounds";
import { FAQ_ITEMS } from "../content";
import { Reveal } from "../site/reveal";

export function Faq() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section className="bh-section" id="faq">
      <div className="bh-wrap bh-faq">
        <Reveal>
          <h2 className="bh-display bh-h2">
            Questions, <em>answered.</em>
          </h2>
        </Reveal>
        <div className="bh-faq-list">
          {FAQ_ITEMS.map((item, i) => {
            const open = openIndex === i;
            return (
              <div
                className="bh-faq-item"
                data-open={open ? "" : undefined}
                key={item.q}
              >
                <button
                  aria-controls={`faq-a-${i}`}
                  aria-expanded={open}
                  className="bh-faq-q"
                  onClick={() => {
                    playClick();
                    setOpenIndex(open ? null : i);
                  }}
                  type="button"
                >
                  {item.q}
                  <span aria-hidden="true" className="bh-faq-mark" />
                </button>
                {/* Every answer stays in the server HTML so search engines
                    can read it. Closed answers collapse to zero height:
                    the transitions.dev accordion, grid rows 0fr to 1fr. */}
                <div className="bh-faq-a" id={`faq-a-${i}`} inert={!open}>
                  <div className="bh-faq-a-inner">
                    <p>{item.a}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
