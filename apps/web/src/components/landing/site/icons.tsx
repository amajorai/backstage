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

const INK = "#000000";
const PAPER = "#ffffff";

// Written from the logo source by the Backstage icon generator.
const MARK =
  "M101 146A62 62 0 0 1 163 84A62 62 0 0 1 225 146V189.52A24 24 0 0 1 215.7 208.5A136 136 0 0 0 189.28 396.36A18 18 0 0 1 174.76 425H151A50 50 0 0 1 101 375ZM187 316a112 112 0 1 0 224 0a112 112 0 1 0 -224 0Z";
const MARK_SMALL =
  "M92 145A65 65 0 0 1 157 80A65 65 0 0 1 222 145V186.06A20 20 0 0 1 214.38 201.77A148 148 0 0 0 186.12 404.79A14 14 0 0 1 174.78 427H142A50 50 0 0 1 92 377ZM194 318a112 112 0 1 0 224 0a112 112 0 1 0 -224 0Z";

/**
 * The Backstage mark: a curtain drawn aside around a solid dot. Together they
 * are the b of Backstage. Two solid pieces in one colour. At 32px and under a
 * second cut with a wider gap keeps the two pieces apart.
 */
export function BackstageMark({
  bare = false,
  size = 28,
}: {
  /**
   * Just the mark, with no tile: it takes the colour of the text around it,
   * so it reads in light and dark. `size` is then its height.
   */
  bare?: boolean;
  size?: number;
}) {
  const d = size <= 32 ? MARK_SMALL : MARK;
  if (bare) {
    return (
      <svg
        aria-hidden="true"
        fill="currentColor"
        height={size}
        viewBox="92 80 326 350"
        width={Math.round((size * 326) / 350)}
      >
        <path d={d} />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" height={size} viewBox="0 0 512 512" width={size}>
      <rect fill={INK} height="512" rx="116" width="512" />
      <path
        d={d}
        fill={PAPER}
        transform="translate(256 256) scale(0.86) translate(-256 -256)"
      />
    </svg>
  );
}
