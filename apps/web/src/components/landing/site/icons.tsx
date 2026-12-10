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
