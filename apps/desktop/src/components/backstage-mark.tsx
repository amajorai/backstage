import { type SVGProps, useId } from "react";

// Written by the Backstage icon generator from the logo source.
// Change the logo there and generate again instead of editing these shapes.
// The camera b: a small b whose stem carries a shutter button and a
// viewfinder, and whose bowl is a lens. At 32 px and under the viewfinder and
// the lens glint drop out and the lens ring gets bolder, so it still reads.

interface BackstageMarkProps extends SVGProps<SVGSVGElement> {
  /** Width and height in pixels. */
  size?: number;
}

/** The Backstage logo without its tile, in the current text colour. */
export function BackstageMark({ size = 16, ...props }: BackstageMarkProps) {
  // useId has colons, which url(#...) references cannot hold.
  const id = `bs-mark${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const small = size <= 32;
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="56 38 416 416"
      width={size}
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <mask
        height="512"
        id={id}
        maskUnits="userSpaceOnUse"
        width="512"
        x="0"
        y="0"
      >
        <rect fill="#fff" height="56" rx="18" width="66" x="126" y="42" />
        <rect fill="#fff" height="378" rx="42" width="98" x="110" y="70" />
        <circle cx="288" cy="318" fill="#fff" r="130" />
        {small ? null : (
          <rect fill="#000" height="46" rx="18" width="46" x="136" y="118" />
        )}
        <circle cx="292" cy="318" fill="#000" r={small ? 76 : 72} />
        <circle cx="292" cy="318" fill="#fff" r={small ? 30 : 40} />
        {small ? null : <circle cx="307" cy="303" fill="#000" r="12" />}
      </mask>
      <rect height="512" mask={`url(#${id})`} width="512" />
    </svg>
  );
}
