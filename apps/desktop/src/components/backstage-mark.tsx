import type { SVGProps } from "react";

// Written by the Backstage icon generator from the logo source.
// Change the logo there and generate again instead of editing these shapes.
// The mark: a curtain drawn aside around a solid dot, together a lowercase b.
// At 32 px and under a second cut with a wider gap keeps the two pieces apart.

const FULL =
  "M101 146A62 62 0 0 1 163 84A62 62 0 0 1 225 146V189.52A24 24 0 0 1 215.7 208.5A136 136 0 0 0 189.28 396.36A18 18 0 0 1 174.76 425H151A50 50 0 0 1 101 375ZM187 316a112 112 0 1 0 224 0a112 112 0 1 0 -224 0Z";
const SMALL =
  "M92 145A65 65 0 0 1 157 80A65 65 0 0 1 222 145V186.06A20 20 0 0 1 214.38 201.77A148 148 0 0 0 186.12 404.79A14 14 0 0 1 174.78 427H142A50 50 0 0 1 92 377ZM194 318a112 112 0 1 0 224 0a112 112 0 1 0 -224 0Z";

interface BackstageMarkProps extends SVGProps<SVGSVGElement> {
  /** Width and height in pixels. */
  size?: number;
}

/** The Backstage logo without its tile, in the current text colour. */
export function BackstageMark({ size = 16, ...props }: BackstageMarkProps) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="76 76 360 360"
      width={size}
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path d={size <= 32 ? SMALL : FULL} />
    </svg>
  );
}
