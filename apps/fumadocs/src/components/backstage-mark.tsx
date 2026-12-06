/*
 * The Backstage mark, bare: a curtain drawn aside around a solid dot, together
 * the b of Backstage, in the colour of the text around it. The same drawing
 * as the site's mark (apps/web/src/components/landing/site/icons.tsx); at this
 * size the small cut is used, with a wider gap between the two pieces.
 */
const MARK_SMALL =
  "M92 145A65 65 0 0 1 157 80A65 65 0 0 1 222 145V186.06A20 20 0 0 1 214.38 201.77A148 148 0 0 0 186.12 404.79A14 14 0 0 1 174.78 427H142A50 50 0 0 1 92 377ZM194 318a112 112 0 1 0 224 0a112 112 0 1 0 -224 0Z";

export function BackstageMark({ size = 22 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size}
      viewBox="92 80 326 350"
      width={Math.round((size * 326) / 350)}
    >
      <path d={MARK_SMALL} />
    </svg>
  );
}
