"use client";

import {
  motion,
  useMotionValue,
  useMotionValueEvent,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";
import { useEffect, useRef, useState } from "react";
import { click as playClick } from "@/lib/sounds";
import { FAQ_ITEMS, LIST_PRICE, PRICE } from "./content";
import { Curtains, Valance } from "./hero";
import {
  CHECKOUT_URL,
  Reveal,
  useMediaQuery,
  usePrefersReducedMotion,
} from "./kit";

// ─── House rules ──────────────────────────────────────────────────────
const RULES = [
  {
    title: "Nothing leaves the building",
    body: "Recording, editing, cutouts and export all happen on your machine. It works offline, and your footage is never uploaded to us.",
  },
  {
    title: "One ticket, no season pass",
    body: "Pay once and keep it. No subscription, no seat counting, and no credits meter ticking in the corner.",
  },
  {
    title: "Bring your own keys",
    body: "AI features run on your own API keys, so you pay the provider's price with nothing added on top. Keys stay in your system keychain.",
  },
  {
    title: "The script is public",
    body: "Backstage is open source under AGPL-3.0. Read it, build it or fork it. If we ever stop, your copy keeps running.",
  },
];

export function HouseRules() {
  return (
    <section className="bs-rules-band" id="house-rules">
      <div aria-hidden="true" className="bs-gelstrip" />
      <div className="bs-wrap bs-section">
        <Reveal className="bs-rules-head">
          <div>
            <span className="bs-label" style={{ color: "var(--brass)" }}>
              Interval
            </span>
            <h2 className="bs-display">House rules.</h2>
          </div>
          <p className="bs-lead">
            A recorder subscription, an editor subscription and a design
            subscription. Or one ticket.
          </p>
        </Reveal>
        <ol className="bs-rules">
          {RULES.map((rule, i) => (
            <li key={rule.title}>
              <Reveal className="bs-rule" delay={i * 90}>
                <span className="bs-label bs-rule-no">Rule {i + 1}</span>
                <h3 className="bs-display">{rule.title}</h3>
                <p>{rule.body}</p>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ─── Tickets ──────────────────────────────────────────────────────────
const INCLUDED = [
  "Recorder, video editor, image studio and agent tools",
  "Mac, Windows and Linux",
  "One year of updates included",
  "Use it on every device you own",
  "Email support straight from the developer",
  "30-day refunds, no questions",
];

export function Tickets({ onDownload }: { onDownload: () => void }) {
  return (
    <section className="bs-section" id="tickets">
      <div className="bs-wrap">
        <Reveal className="bs-tickets-head">
          <span className="bs-label" style={{ color: "var(--brass)" }}>
            Box office
          </span>
          <h2 className="bs-display">
            One ticket. <em>Every show.</em>
          </h2>
          <p className="bs-lead">
            Launch price: ${PRICE} once, down from ${LIST_PRICE}. A year of
            updates is included, and the app keeps working after that.
          </p>
        </Reveal>

        <Reveal delay={120}>
          <div className="bs-ticket">
            <div className="bs-ticket-main">
              <div aria-hidden="true" className="bs-ticket-foil" />
              <div className="bs-ticket-body">
                <div className="bs-label bs-ticket-kicker">
                  <span>A Major presents</span>
                  <span>All four acts</span>
                  <span>No expiry</span>
                </div>
                <h3 className="bs-display">Backstage Lifetime</h3>
                <p>
                  One payment for every tool on every platform. It is yours to
                  keep.
                </p>
                <ul className="bs-ticket-list">
                  {INCLUDED.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="bs-ticket-stub">
              <span className="bs-label bs-admit">Admit one</span>
              <div className="bs-price">
                <span className="bs-display bs-price-now">${PRICE}</span>
                <span className="bs-price-was">${LIST_PRICE}</span>
              </div>
              <small>
                USD, paid once through Polar. No renewal and no card kept on
                file.
              </small>
              <a
                className="bs-btn bs-btn-primary"
                data-polar-checkout
                data-polar-checkout-theme="dark"
                href={CHECKOUT_URL}
                onClick={playClick}
              >
                Buy Backstage Lifetime
              </a>
            </div>
          </div>
          <p className="bs-tickets-foot">
            Not sure yet?{" "}
            <button onClick={onDownload} type="button">
              Download it free
            </button>{" "}
            and look around first.
          </p>
        </Reveal>
      </div>
    </section>
  );
}

// ─── FAQ ──────────────────────────────────────────────────────────────

export function Faq() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section className="bs-section" id="faq" style={{ paddingTop: 0 }}>
      <div className="bs-wrap bs-faq">
        <Reveal>
          <span className="bs-label" style={{ color: "var(--brass)" }}>
            FAQ
          </span>
          <h2 className="bs-display">Questions from the stalls.</h2>
        </Reveal>
        <Reveal delay={120}>
          <div className="bs-faq-list">
            {FAQ_ITEMS.map((item, i) => {
              const open = openIndex === i;
              return (
                <div className="bs-faq-item" key={item.q}>
                  <button
                    aria-controls={`faq-a-${i}`}
                    aria-expanded={open}
                    className="bs-faq-q"
                    onClick={() => {
                      playClick();
                      setOpenIndex(open ? null : i);
                    }}
                    type="button"
                  >
                    {item.q}
                    <span aria-hidden="true" className="bs-faq-mark">
                      +
                    </span>
                  </button>
                  {/* Every answer stays in the server HTML so search engines
                      can read it. Closed answers collapse to zero height. */}
                  <motion.div
                    animate={
                      open
                        ? { height: "auto", opacity: 1 }
                        : { height: 0, opacity: 0 }
                    }
                    className="bs-faq-a"
                    id={`faq-a-${i}`}
                    inert={!open}
                    initial={false}
                    transition={{
                      duration: 0.35,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                  >
                    <p>{item.a}</p>
                  </motion.div>
                </div>
              );
            })}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

// ─── Curtain call ─────────────────────────────────────────────────────
// The curtains draw shut as the section scrolls in, and the last call to
// action is written on the closed curtain.
export function CurtainCall({ onDownload }: { onDownload: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  const narrow = useMediaQuery("(max-width: 720px)");
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "start 0.2"],
  });
  const target = useTransform(scrollYProgress, [0, 1], [1, 0]);
  const sprung = useSpring(target, { stiffness: 70, damping: 20 });
  const shut = useMotionValue(0);
  const progress = reduced ? shut : sprung;

  const fade = (p: number) => {
    const el = copyRef.current;
    if (el) {
      el.style.opacity = String(Math.min(1, Math.max(0, 1 - p * 2.4)));
    }
  };

  useMotionValueEvent(progress, "change", fade);

  // biome-ignore lint/correctness/useExhaustiveDependencies: sync once per source
  useEffect(() => {
    fade(progress.get());
  }, [progress]);

  return (
    <section className="bs-finale bs-on-stage" ref={ref}>
      <div aria-hidden="true" className="bs-backdrop" />
      <div aria-hidden="true" className="bs-floor" />
      <Curtains narrow={narrow} progress={progress} />
      <Valance />
      <div className="bs-finale-copy" ref={copyRef}>
        <span className="bs-label" style={{ color: "var(--brass-lit)" }}>
          Curtain call
        </span>
        <h2 className="bs-display">
          That&apos;s the show. <em>Now make yours.</em>
        </h2>
        <p>
          Download Backstage free and look around, or pay ${PRICE} once and keep
          it for good.
        </p>
        <div className="bs-hero-cta" style={{ marginTop: 6 }}>
          <a
            className="bs-btn bs-btn-cream bs-btn-lg"
            data-polar-checkout
            data-polar-checkout-theme="dark"
            href={CHECKOUT_URL}
            onClick={playClick}
          >
            Get your ticket · ${PRICE}
          </a>
          <button
            className="bs-btn bs-btn-ghost bs-btn-lg"
            onClick={onDownload}
            type="button"
          >
            Download free
          </button>
        </div>
        <span className="bs-label" style={{ color: "rgb(255 246 234 / 0.8)" }}>
          30-day refunds · No subscription · Open source
        </span>
      </div>
    </section>
  );
}
