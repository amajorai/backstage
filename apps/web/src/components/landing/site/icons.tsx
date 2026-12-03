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

const INK = "#1c1a1a";
const PAPER = "#fbf6ec";
const RED = "#ff5a47";

/**
 * The Backstage mark: a small b that is also a camera. The stem carries a red
 * shutter button and a viewfinder, the bowl is the lens. At 32px and under
 * the viewfinder and glint drop out and the lens ring gets bolder.
 */
export function BackstageMark({ size = 28 }: { size?: number }) {
  // A fixed id per cut is safe to repeat: every copy draws the same mask,
  // and it matches between the server render and hydration.
  const small = size <= 32;
  const mask = small ? "bs-mark-b-sm" : "bs-mark-b";
  return (
    <svg aria-hidden="true" height={size} viewBox="0 0 512 512" width={size}>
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
      <rect fill={INK} height="512" rx="116" width="512" />
      <rect fill={RED} height="56" rx="18" width="66" x="126" y="42" />
      <rect fill={PAPER} height="512" mask={`url(#${mask})`} width="512" />
    </svg>
  );
}
