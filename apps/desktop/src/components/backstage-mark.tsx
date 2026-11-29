import type { SVGProps } from "react";

// Written by the Backstage icon generator from the logo source.
// Change the logo there and generate again instead of editing these paths.
// One shape: the stage frame with the opening between two tied-back curtains
// cut out. The smaller cuts part the curtains a little at the top, so the gap
// survives at a few pixels.
const MARK =
  "M140 96 H372 Q416 96 416 140 V416 H96 V140 Q96 96 140 96 Z M256 96 C250 206 202 288 132 296 C162 322 180 360 186 416 H326 C332 360 350 322 380 296 C310 288 262 206 256 96 Z";
const MARK_SMALL =
  "M140 96 H372 Q416 96 416 140 V416 H96 V140 Q96 96 140 96 Z M242 96 C236 206 196 284 126 292 C156 318 170 356 176 416 H336 C342 356 356 318 386 292 C316 284 276 206 270 96 Z";
const MARK_TINY =
  "M140 96 H372 Q416 96 416 140 V416 H96 V140 Q96 96 140 96 Z M229 96 C223 206 198 284 128 292 C158 318 170 356 176 416 H336 C342 356 354 318 384 292 C314 284 289 206 283 96 Z";

interface BackstageMarkProps extends SVGProps<SVGSVGElement> {
  /** Width and height in pixels. */
  size?: number;
}

/** The Backstage logo without its tile, in the current text colour. */
export function BackstageMark({ size = 16, ...props }: BackstageMarkProps) {
  let d = MARK;
  if (size <= 20) {
    d = MARK_TINY;
  } else if (size <= 32) {
    d = MARK_SMALL;
  }
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="88 88 336 336"
      width={size}
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path clipRule="evenodd" d={d} fillRule="evenodd" />
    </svg>
  );
}
