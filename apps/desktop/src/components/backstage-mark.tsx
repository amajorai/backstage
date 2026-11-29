import { type SVGProps, useId } from "react";

// Written by the Backstage icon generator from the logo source.
// Change the logo there and generate again instead of editing these paths.
const DRAPE =
  "M140 96 H218 Q244 96 244 122 C244 198 206 262 158 292 C150 298 150 314 158 320 C184 340 198 368 198 392 Q198 416 174 416 H140 Q96 416 96 372 V140 Q96 96 140 96 Z";
const PLEAT = "M178 126 C178 190 162 242 134 274";
const MIRROR = "translate(512 0) scale(-1 1)";

interface BackstageMarkProps extends SVGProps<SVGSVGElement> {
  /** Width and height in pixels. */
  size?: number;
  /** Draw the fold in each curtain. Off by default at small sizes, where it blurs. */
  pleat?: boolean;
}

/** The Backstage logo without its tile, in the current text colour. */
export function BackstageMark({
  size = 16,
  pleat = size >= 40,
  ...props
}: BackstageMarkProps) {
  const maskId = useId();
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
      {pleat && (
        <mask
          height="512"
          id={maskId}
          maskUnits="userSpaceOnUse"
          width="512"
          x="0"
          y="0"
        >
          <rect fill="#fff" height="512" width="512" />
          <g fill="none" stroke="#000" strokeLinecap="round" strokeWidth="12">
            <path d={PLEAT} />
            <path d={PLEAT} transform={MIRROR} />
          </g>
        </mask>
      )}
      <g mask={pleat ? `url(#${maskId})` : undefined}>
        <path d={DRAPE} />
        <path d={DRAPE} transform={MIRROR} />
      </g>
    </svg>
  );
}
