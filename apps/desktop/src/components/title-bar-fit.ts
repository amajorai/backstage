/**
 * How a title bar with something in its middle fits a width:
 * - centered: the middle is exactly in the middle
 * - flowing: the middle sits in the space the title and the actions leave
 * - tight: the same, and labels that repeat an icon or a button are hidden
 * - stacked: the middle has a row of its own
 */
export type TitleBarFit = "centered" | "flowing" | "tight" | "stacked";

const CENTERED_FROM = 1120;
const FLOWING_FROM = 896;
const TIGHT_FROM = 736;

export const titleBarFit = (width: number): TitleBarFit => {
  if (width >= CENTERED_FROM) {
    return "centered";
  }
  if (width >= FLOWING_FROM) {
    return "flowing";
  }
  return width >= TIGHT_FROM ? "tight" : "stacked";
};
