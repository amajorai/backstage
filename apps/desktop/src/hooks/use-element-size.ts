import { type RefObject, useEffect, useState } from "react";

export interface ElementSize {
  width: number;
  height: number;
}

/**
 * The content box size of `ref`'s element, kept current with a
 * ResizeObserver. Starts at `initialSize` until the first measurement.
 */
export function useElementSize(
  ref: RefObject<HTMLElement | null>,
  initialSize: ElementSize
): ElementSize {
  const [size, setSize] = useState(initialSize);

  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        setSize({ width, height });
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  return size;
}
