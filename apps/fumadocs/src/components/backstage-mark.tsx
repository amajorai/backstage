"use client";

import { useId } from "react";

/*
 * The Backstage mark, bare: the small camera b with its red record light, in
 * the colour of the text around it. Drawn from the same paths as the site's
 * mark (apps/web/src/components/landing/site/icons.tsx); at this size the
 * small cut is used, without the viewfinder and glint.
 */
const RECORD_RED = "#ff5a47";

export function BackstageMark({ size = 22 }: { size?: number }) {
  // One mask id per copy: the navbar renders a hidden mobile copy too, and a
  // mask inside a display:none svg draws nothing in Chromium.
  const maskId = `bs-mark-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg
      aria-hidden="true"
      height={size}
      viewBox="110 42 308 406"
      width={Math.round((size * 308) / 406)}
    >
      <defs>
        <mask
          height="512"
          id={maskId}
          maskUnits="userSpaceOnUse"
          width="512"
          x="0"
          y="0"
        >
          <rect fill="#fff" height="378" rx="42" width="98" x="110" y="70" />
          <circle cx="288" cy="318" fill="#fff" r="130" />
          <circle cx="292" cy="318" fill="#000" r="76" />
          <circle cx="292" cy="318" fill="#fff" r="30" />
        </mask>
      </defs>
      <rect fill={RECORD_RED} height="56" rx="18" width="66" x="126" y="42" />
      <rect
        fill="currentColor"
        height="512"
        mask={`url(#${maskId})`}
        width="512"
      />
    </svg>
  );
}
