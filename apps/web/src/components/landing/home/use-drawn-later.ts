import { useLayoutEffect } from "react";
import "./later.css";

/** Marks the wrapper whose sections later.css draws only when near. */
export const DRAWN_LATER = "bh-later";

const nextFrame = () =>
  new Promise<void>((done) => {
    requestAnimationFrame(() => done());
  });

const idle = () =>
  new Promise<void>((done) => {
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(() => done());
    } else {
      setTimeout(done, 200);
    }
  });

// Whether this page has been on screen before since the site was opened.
let seenBefore = false;

/** Back and Reload return to a place on the page, so its height must be real. */
const returnsToAPlace = () => {
  const [visit] = performance.getEntriesByType("navigation");
  const again = seenBefore;
  seenBefore = true;
  return (
    again ||
    (visit instanceof PerformanceNavigationTiming && visit.type !== "navigate")
  );
};

/**
 * Teaches the browser the real height of every section that is drawn later,
 * so the scroll bar, a link to a section and Back all land where they would
 * on a fully drawn page. Each section is drawn once, one at a time while the
 * page is idle, and the browser remembers its size from then on. A link to a
 * section, Back and Reload do not wait for that: they draw them all first.
 */
export function useDrawnLater() {
  useLayoutEffect(() => {
    const sections = [
      ...document.querySelectorAll<HTMLElement>(`.${DRAWN_LATER} > *`),
    ].filter(
      (section) => getComputedStyle(section).contentVisibility === "auto"
    );
    if (!sections.length) {
      seenBefore = true;
      return;
    }
    let gone = false;

    const draw = (some: HTMLElement[]) => {
      for (const section of some) {
        section.style.contentVisibility = "visible";
      }
    };
    // The browser notes a drawn section's size as a frame ends, so it takes
    // two frames before the section may rest again.
    const rest = async (some: HTMLElement[]) => {
      await nextFrame();
      await nextFrame();
      for (const section of some) {
        section.style.contentVisibility = "";
      }
    };

    const measure = async () => {
      for (const section of sections) {
        await idle();
        if (gone) {
          return;
        }
        draw([section]);
        await rest([section]);
      }
    };

    const onClick = (event: MouseEvent) => {
      const link =
        event.target instanceof Element ? event.target.closest("a") : null;
      if (link?.hash && link.pathname === window.location.pathname) {
        draw(sections);
        rest(sections);
      }
    };

    // Turning a phone changes every height.
    let width = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        measure();
      }
    };

    if (returnsToAPlace() || window.location.hash) {
      draw(sections);
      rest(sections);
    }
    if (document.readyState === "complete") {
      measure();
    } else {
      window.addEventListener("load", measure, { once: true });
    }
    document.addEventListener("click", onClick, { capture: true });
    window.addEventListener("resize", onResize);
    return () => {
      gone = true;
      window.removeEventListener("load", measure);
      document.removeEventListener("click", onClick, { capture: true });
      window.removeEventListener("resize", onResize);
    };
  }, []);
}
