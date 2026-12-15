"use client";

import { useEffect, useRef, useState } from "react";
import "./faq.css";
import { click as playClick } from "@/lib/sounds";
import { FAQ_ITEMS } from "../content";
import { Reveal } from "../site/reveal";

export function Faq() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  // The row that just closed: its question pulls the rows below up a few
  // px as the answer springs shut (faq.css), then this clears.
  const [closingIndex, setClosingIndex] = useState<number | null>(null);
  const answers = useRef<(HTMLDivElement | null)[]>([]);

  // Closed answers are hidden "until found": out of the tab order and the
  // accessibility tree, but find-in-page still reaches them and opens the
  // row. A row that just closed waits for its spring to finish first.
  useEffect(() => {
    const timers: number[] = [];
    answers.current.forEach((el, i) => {
      if (!el) {
        return;
      }
      if (i === openIndex) {
        el.removeAttribute("hidden");
      } else if (el.hasAttribute("hidden")) {
        el.setAttribute("hidden", "until-found");
      } else {
        timers.push(
          window.setTimeout(() => el.setAttribute("hidden", "until-found"), 700)
        );
      }
    });
    return () => {
      for (const id of timers) {
        window.clearTimeout(id);
      }
    };
  }, [openIndex]);

  useEffect(() => {
    const cleanups = answers.current.map((el, i) => {
      if (!el) {
        return () => undefined;
      }
      const onMatch = () => setOpenIndex(i);
      el.addEventListener("beforematch", onMatch);
      return () => el.removeEventListener("beforematch", onMatch);
    });
    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, []);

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
                data-closing={closingIndex === i ? "" : undefined}
                data-open={open ? "" : undefined}
                key={item.q}
              >
                <button
                  aria-controls={`faq-a-${i}`}
                  aria-expanded={open}
                  className="bh-faq-q"
                  onAnimationEnd={(event) => {
                    if (event.animationName === "spring-close-pull") {
                      setClosingIndex(null);
                    }
                  }}
                  onClick={() => {
                    playClick();
                    if (openIndex !== null) {
                      setClosingIndex(openIndex);
                    }
                    setOpenIndex(open ? null : i);
                  }}
                  type="button"
                >
                  {item.q}
                  <span aria-hidden="true" className="bh-faq-mark" />
                </button>
                {/* Every answer stays in the server HTML so search engines
                    can read it. Closed answers collapse to zero height:
                    the springs of beui's bouncy accordion (faq.css). */}
                <div
                  className="bh-faq-a"
                  id={`faq-a-${i}`}
                  ref={(el) => {
                    answers.current[i] = el;
                  }}
                >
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
