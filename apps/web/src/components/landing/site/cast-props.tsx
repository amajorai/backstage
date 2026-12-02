// The props: small shapes that float around the Backstage cast. Split out of
// cast.tsx so each file stays short. Every drawing is decoration.

import type { ReactNode } from "react";

const INK = "var(--c-ink)";
// Limbs and handles stand on the page, so they flip with the theme.
const LIMB = "var(--cast-limb)";

/** The props: small shapes that float around the cast. */
export const PROPS: Record<string, ReactNode> = {
  cursor: (
    <path
      d="M14 8v34l9-8 7 15 7-3-7-15h12z"
      fill={INK}
      stroke="#fff"
      strokeLinejoin="round"
      strokeWidth="3"
    />
  ),
  play: (
    <path
      d="M17 10c0-4 4-6 8-4l22 14c3 2 3 6 0 8L25 42c-4 2-8 0-8-4z"
      fill="var(--c-orange)"
    />
  ),
  ring: (
    <circle
      cx="30"
      cy="30"
      fill="none"
      r="15"
      stroke="var(--c-pink)"
      strokeWidth="7"
    />
  ),
  dot: <circle cx="30" cy="30" fill="var(--c-teal)" r="12" />,
  plus: (
    <path
      d="M30 14v32M14 30h32"
      stroke="var(--c-violet)"
      strokeLinecap="round"
      strokeWidth="8"
    />
  ),
  wave: (
    <g stroke="var(--c-blue)" strokeLinecap="round" strokeWidth="5">
      <path d="M12 26v8M21 18v24M30 10v40M39 20v20M48 25v10" />
    </g>
  ),
  scissors: (
    <g fill="none" stroke={LIMB} strokeLinecap="round" strokeWidth="4">
      <circle cx="18" cy="42" fill="var(--c-yellow)" r="7" />
      <circle cx="40" cy="42" fill="var(--c-yellow)" r="7" />
      <path d="M22 36 44 12M36 36 16 12" />
    </g>
  ),
  // A soft round floor for a cluster to stand on.
  disk: <circle cx="30" cy="30" fill="var(--cast-disk)" r="30" />,
  star: (
    <g>
      <path
        d="M30 6.5l6.4 13.3 14.6 2-10.6 10.2 2.6 14.5L30 39.6l-13 6.9 2.6-14.5L9 21.8l14.6-2z"
        fill="var(--c-yellow)"
        stroke="var(--c-yellow)"
        strokeLinejoin="round"
        strokeWidth="5"
      />
      <path d="M24 20l5-10 2 4-4 8z" fill="#fff" opacity="0.45" />
    </g>
  ),
  heart: (
    <g>
      <path
        d="M30 50C14 39 7 30 7 21a11 11 0 0 1 23-5 11 11 0 0 1 23 5c0 9-7 18-23 29z"
        fill="var(--c-red)"
      />
      <ellipse
        cx="19"
        cy="20"
        fill="#fff"
        opacity="0.4"
        rx="5"
        ry="3"
        transform="rotate(-40 19 20)"
      />
    </g>
  ),
  // A play token, striped like a coin.
  token: (
    <g>
      <circle cx="30" cy="30" fill="var(--c-orange)" r="24" />
      <path d="M14 42 42 14l6 6-28 28z" fill="#fff" opacity="0.28" />
      <path d="M25 20v20l16-10z" fill="#fff" strokeLinejoin="round" />
    </g>
  ),
  // The zoom lens.
  lens: (
    <g strokeLinecap="round">
      <path d="M38 38 52 52" stroke={LIMB} strokeWidth="8" />
      <circle
        cx="26"
        cy="26"
        fill="#fff"
        r="17"
        stroke="var(--c-blue)"
        strokeWidth="7"
      />
      <path
        d="M18 22a9 9 0 0 1 7-6"
        fill="none"
        stroke="var(--c-blue)"
        strokeWidth="3.5"
      />
    </g>
  ),
  reel: (
    <g>
      <circle cx="30" cy="30" fill="var(--c-violet)" r="24" />
      <g fill="var(--cast-disk)">
        <circle cx="30" cy="16" r="6" />
        <circle cx="43" cy="26" r="6" />
        <circle cx="38" cy="42" r="6" />
        <circle cx="22" cy="42" r="6" />
        <circle cx="17" cy="26" r="6" />
      </g>
      <circle cx="30" cy="30" fill="var(--c-ink)" r="3.5" />
    </g>
  ),
  mic: (
    <g>
      <rect fill="var(--c-pink)" height="30" rx="10" width="20" x="20" y="6" />
      <path
        d="M25 14h10M25 21h10"
        opacity="0.6"
        stroke="#fff"
        strokeLinecap="round"
        strokeWidth="3"
      />
      <path
        d="M14 28a16 16 0 0 0 32 0M30 44v9M22 54h16"
        fill="none"
        stroke={LIMB}
        strokeLinecap="round"
        strokeWidth="4.5"
      />
    </g>
  ),
  // A chat bubble, mid thought.
  bubble: (
    <g>
      <path
        d="M8 14a10 10 0 0 1 10-10h28a10 10 0 0 1 10 10v16a10 10 0 0 1-10 10H24l-12 10 2-11a10 10 0 0 1-6-9z"
        fill="var(--c-green)"
      />
      <g fill="#fff">
        <circle cx="21" cy="22" r="4" />
        <circle cx="32" cy="22" r="4" />
        <circle cx="43" cy="22" r="4" />
      </g>
    </g>
  ),
  check: (
    <g>
      <circle cx="30" cy="30" fill="var(--cast-disk-2)" r="24" />
      <path
        d="M19 31l8 8 15-17"
        fill="none"
        stroke="var(--c-green)"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="7"
      />
    </g>
  ),
};
