"use client";

import { clsx } from "clsx";
import type { CSSProperties, ReactNode } from "react";
import { useInView } from "./use-in-view";

/** Rises into place the first time it scrolls into view. */
export function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const { ref, inView } = useInView<HTMLDivElement>({
    rootMargin: "0px 0px -10% 0px",
  });

  return (
    <div
      className={clsx("bh-reveal", className)}
      data-in={inView ? "" : undefined}
      ref={ref}
      style={{ "--d": `${delay}ms` } as CSSProperties}
    >
      {children}
    </div>
  );
}
