interface PageFallbackProps {
  bare?: boolean;
  screen?: boolean;
}

/** Quiet placeholder while a page chunk loads: the same card the page sits
 * in, with a spinner that only fades in if loading takes noticeably long. */
export function PageFallback({
  bare = false,
  screen = false,
}: PageFallbackProps) {
  let frame =
    "relative mx-1 mb-1 flex flex-1 items-center justify-center overflow-hidden rounded-xl border-2 border-border bg-background";
  if (screen) {
    frame = "flex h-screen items-center justify-center bg-muted";
  } else if (bare) {
    frame = "flex h-full min-h-0 flex-1 items-center justify-center";
  }
  return (
    <div className={frame}>
      <div className="bs-delayed-spinner size-5 rounded-full border-2 border-muted-foreground/40 border-t-transparent" />
    </div>
  );
}
