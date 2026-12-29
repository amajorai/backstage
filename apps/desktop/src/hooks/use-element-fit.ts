import { type RefObject, useLayoutEffect, useState } from "react";

/**
 * The layout that fits the width of `ref`'s element, by `fitFor` (a function
 * outside the component). It renders again only when the layout changes, and
 * an element that is off screen (width 0) keeps the layout it had.
 */
export function useElementFit<Fit extends string>(
  ref: RefObject<HTMLElement | null>,
  fitFor: (width: number) => Fit,
  initialWidth: number
): Fit {
  const [fit, setFit] = useState(() => fitFor(initialWidth));

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const update = () => {
      const width = element.clientWidth;
      if (width > 0) {
        setFit(fitFor(width));
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, fitFor]);

  return fit;
}
