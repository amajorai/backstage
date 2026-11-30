/** One radius for all corners, or [top left, top right, bottom right, bottom left]. */
export type CornerRadius = number | [number, number, number, number];

export const CORNER_LABELS = ["TL", "TR", "BR", "BL"] as const;

/** The four corner radii of a layer. */
export function toRadii(
  cornerRadius: CornerRadius
): [number, number, number, number] {
  if (typeof cornerRadius === "number") {
    return [cornerRadius, cornerRadius, cornerRadius, cornerRadius];
  }
  return cornerRadius;
}

/** True when every corner has the same radius. */
export function isUniformRadius(cornerRadius: CornerRadius): boolean {
  const [a, b, c, d] = toRadii(cornerRadius);
  return a === b && b === c && c === d;
}

/** The radii with one corner changed. */
export function withCornerRadius(
  cornerRadius: CornerRadius,
  index: number,
  value: number
): [number, number, number, number] {
  const radii: [number, number, number, number] = [...toRadii(cornerRadius)];
  radii[index] = value;
  return radii;
}
