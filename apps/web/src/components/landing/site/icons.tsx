const GITHUB_PATH =
  "M512 0C229.12 0 0 229.12 0 512c0 226.56 146.56 417.92 350.08 485.76 25.6 4.48 35.2-10.88 35.2-24.32 0-12.16-.64-52.48-.64-95.36-128.64 23.68-161.92-31.36-172.16-60.16-5.76-14.72-30.72-60.16-52.48-72.32-17.92-9.6-43.52-33.28-.64-33.92 40.32-.64 69.12 37.12 78.72 52.48 46.08 77.44 119.68 55.68 149.12 42.24 4.48-33.28 17.92-55.68 32.64-68.48-113.92-12.8-232.96-56.96-232.96-252.8 0-55.68 19.84-101.76 52.48-137.6-5.12-12.8-23.04-65.28 5.12-135.68 0 0 42.88-13.44 140.8 52.48 40.96-11.52 84.48-17.28 128-17.28s87.04 5.76 128 17.28c97.92-66.56 140.8-52.48 140.8-52.48 28.16 70.4 10.24 122.88 5.12 135.68 32.64 35.84 52.48 81.28 52.48 137.6 0 196.48-119.68 240-233.6 252.8 18.56 16 34.56 46.72 34.56 94.72 0 68.48-.64 123.52-.64 140.8 0 13.44 9.6 29.44 35.2 24.32C877.44 929.92 1024 737.92 1024 512 1024 229.12 794.88 0 512 0";

// GitHub's mark, from svgl like the other outside logos (see logos.tsx).
export function GitHubIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="0 0 1024 1024"
      width={size}
    >
      <path clipRule="evenodd" d={GITHUB_PATH} fillRule="evenodd" />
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
export function BackstageMark({
  bare = false,
  size = 28,
}: {
  /**
   * Just the b, with no tile: it takes the colour of the text around it, so
   * it reads in light and dark. `size` is then its height.
   */
  bare?: boolean;
  size?: number;
}) {
  // A fixed id per cut is safe to repeat: every copy draws the same mask,
  // and it matches between the server render and hydration.
  const small = size <= 32;
  const mask = small ? "bs-mark-b-sm" : "bs-mark-b";
  if (bare) {
    // The b's own bounds, from the top of the record light to the foot.
    return (
      <svg
        aria-hidden="true"
        height={size}
        viewBox="110 42 308 406"
        width={Math.round((size * 308) / 406)}
      >
        <MarkMask id={mask} small={small} />
        <rect fill={RED} height="56" rx="18" width="66" x="126" y="42" />
        <rect
          fill="currentColor"
          height="512"
          mask={`url(#${mask})`}
          width="512"
        />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" height={size} viewBox="0 0 512 512" width={size}>
      <MarkMask id={mask} small={small} />
      <rect fill={INK} height="512" rx="116" width="512" />
      <rect fill={RED} height="56" rx="18" width="66" x="126" y="42" />
      <rect fill={PAPER} height="512" mask={`url(#${mask})`} width="512" />
    </svg>
  );
}

/** The b as a mask: the stem and bowl, less the viewfinder and lens. */
function MarkMask({ id, small }: { id: string; small: boolean }) {
  return (
    <defs>
      <mask
        height="512"
        id={id}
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
  );
}
