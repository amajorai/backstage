import { useEffect, useRef, useState } from "react";

/**
 * Turns true the first time the element scrolls into view, and stays true.
 * Pass IntersectionObserver options to say how much of it must show.
 */
export function useInView<T extends Element>({
  rootMargin,
  threshold,
}: Pick<IntersectionObserverInit, "rootMargin" | "threshold"> = {}) {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin, threshold }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [rootMargin, threshold]);

  return { ref, inView };
}
