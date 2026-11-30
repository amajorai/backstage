export function GitHubIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path d="M12 .5A12 12 0 0 0 0 12.5a12 12 0 0 0 8.2 11.4c.6.1.8-.3.8-.6v-2.1c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1.1-.8.1-.8.1-.8 1.3.1 1.9 1.3 1.9 1.3 1.1 1.9 2.9 1.4 3.7 1 .1-.8.4-1.4.7-1.7-2.7-.3-5.5-1.3-5.5-6 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.7 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.7-2.8 5.7-5.5 6 .4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 24 12.5 12 12 0 0 0 12 .5Z" />
    </svg>
  );
}

// The Backstage mark is one shape: the stage frame with the opening between
// two tied-back curtains cut out. The small cut parts the curtains a little
// at the top, so the gap survives at a few pixels.
const CURTAIN_MARK =
  "M140 96 H372 Q416 96 416 140 V416 H96 V140 Q96 96 140 96 Z M256 96 C250 206 202 288 132 296 C162 322 180 360 186 416 H326 C332 360 350 322 380 296 C310 288 262 206 256 96 Z";
const CURTAIN_MARK_SMALL =
  "M140 96 H372 Q416 96 416 140 V416 H96 V140 Q96 96 140 96 Z M229 96 C223 206 198 284 128 292 C158 318 170 356 176 416 H336 C342 356 354 318 384 292 C314 284 289 206 283 96 Z";

/** The Backstage mark: a stage seen through its curtains. */
export function CurtainMark({ size = 18 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="88 88 336 336"
      width={size}
    >
      <path
        clipRule="evenodd"
        d={size <= 20 ? CURTAIN_MARK_SMALL : CURTAIN_MARK}
        fillRule="evenodd"
      />
    </svg>
  );
}
