// Whether the strip has to scroll, and which end is out of view.
import { type RefObject, useCallback, useLayoutEffect, useState } from "react";
import type { StripSegment } from "@/components/tabs/tab-strip-model";

export function useStripOverflow(
  stripRef: RefObject<HTMLDivElement | null>,
  segments: StripSegment[]
) {
  const [overflow, setOverflow] = useState({
    scrolls: false,
    atStart: true,
    atEnd: true,
  });

  // When the tabs no longer fit they stop shrinking and the strip scrolls.
  const measureOverflow = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) {
      return;
    }
    const next = {
      scrolls: strip.scrollWidth > strip.clientWidth + 1,
      atStart: strip.scrollLeft <= 1,
      atEnd: strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1,
    };
    setOverflow((prev) =>
      prev.scrolls === next.scrolls &&
      prev.atStart === next.atStart &&
      prev.atEnd === next.atEnd
        ? prev
        : next
    );
  }, [stripRef]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new set of segments means new children to observe.
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!strip) {
      return;
    }
    measureOverflow();
    const observer = new ResizeObserver(measureOverflow);
    observer.observe(strip);
    for (const child of strip.children) {
      observer.observe(child);
    }
    return () => observer.disconnect();
  }, [measureOverflow, segments, stripRef]);

  return { measureOverflow, overflow };
}
