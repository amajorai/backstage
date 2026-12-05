import type { SVGProps } from "react";
import "./backstage-mark.css";

// The Backstage mark: a small b that is also a camera. The stem carries a red
// shutter button and a viewfinder, the bowl is the lens. The same drawing as
// the site's header mark and the app icon. At 32px and under the viewfinder
// and glint drop out and the lens ring gets bolder, so the b still reads.

const PAPER = "#fbf6ec";
const RED = "#ff5a47";

interface BackstageMarkProps extends SVGProps<SVGSVGElement> {
  /** Width and height in pixels. */
  size?: number;
}

/** The Backstage logo on its tile, in colour. */
export function BackstageMark({ size = 16, ...props }: BackstageMarkProps) {
  // A fixed id per cut is safe to repeat: every copy draws the same mask.
  const small = size <= 32;
  const mask = small ? "bs-mark-b-sm" : "bs-mark-b";
  return (
    <svg
      aria-hidden="true"
      height={size}
      viewBox="0 0 512 512"
      width={size}
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <defs>
        <mask
          height="512"
          id={mask}
          maskUnits="userSpaceOnUse"
          width="512"
          x="0"
          y="0"
        >
          <rect fill="#fff" height="378" rx="42" width="98" x="110" y="70" />
          <circle cx="288" cy="318" fill="#fff" r="130" />
          {small ? null : (
            <rect fill="#000" height="46" rx="18" width="46" x="136" y="118" />
          )}
          <circle cx="292" cy="318" fill="#000" r={small ? 76 : 72} />
          <circle cx="292" cy="318" fill="#fff" r={small ? 30 : 40} />
          {small ? null : <circle cx="307" cy="303" fill="#000" r="12" />}
        </mask>
      </defs>
      <rect className="bs-mark-tile" height="512" rx="116" width="512" />
      <rect fill={RED} height="56" rx="18" width="66" x="126" y="42" />
      <rect fill={PAPER} height="512" mask={`url(#${mask})`} width="512" />
    </svg>
  );
}
