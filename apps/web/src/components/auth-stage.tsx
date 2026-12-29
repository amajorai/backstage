import Link from "next/link";
import { type ReactNode, useEffect, useRef } from "react";
import { type Placement, Scene } from "./landing/site/cast";

// Rec and Bot wait by the box office window, with a few props.
const BOX_OFFICE: Placement[] = [
  { name: "rec", size: "clamp(88px, 9vw, 120px)", x: 30, y: 52, rot: -5 },
  { name: "bot", size: "clamp(70px, 7vw, 96px)", x: 62, y: 60, delay: 0.8 },
  { name: "play", size: "40px", x: 84, y: 26, rot: 12, delay: 1.4 },
  { name: "dot", size: "22px", x: 8, y: 20, delay: 0.4 },
];

/** The way back from the pages for a forgotten password. */
export function BackToSignIn() {
  return (
    <Link className="ac-switch" href="/login?form=sign-in">
      Back to sign in
    </Link>
  );
}

/**
 * The frame of the account forms: a box office window with the title, and the
 * counter beside it with the form, or with what comes after it.
 */
export function AuthStage({
  blurb,
  children,
  focusTitle = false,
  title,
}: {
  /** One line under the title, in the box office window. */
  blurb: ReactNode;
  children: ReactNode;
  /**
   * Moves focus to the title. For a stage that takes the place of a form, so
   * a screen reader reads what happened.
   */
  focusTitle?: boolean;
  title: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusTitle) {
      heading.current?.focus();
    }
  }, [focusTitle]);

  return (
    <section className="ac-stage">
      <div className="bh-wrap ac-box">
        <div className="ac-window">
          <Scene className="ac-cast" items={BOX_OFFICE} />
          <span className="bh-eyebrow">Box office</span>
          <h1
            className="bh-display ac-title"
            ref={heading}
            tabIndex={focusTitle ? -1 : undefined}
          >
            {title}
          </h1>
          <p className="ac-blurb">{blurb}</p>
        </div>

        <div className="ac-counter">{children}</div>
      </div>
    </section>
  );
}
