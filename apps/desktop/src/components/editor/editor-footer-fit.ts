/**
 * What the footer of the image editor shows at a width. Save is on screen in
 * every one of them:
 * - full: the canvas size, page view buttons, zoom buttons, Export and Save
 * - compact: the page view and zoom buttons are one menu
 * - narrow: Export is in the Save menu
 * - tiny: the canvas size is in the view menu only
 * - mini: the view menu is an icon, without the zoom beside it
 */
export type EditorFooterFit = "full" | "compact" | "narrow" | "tiny" | "mini";

const FULL_FROM = 576;
const COMPACT_FROM = 400;
const NARROW_FROM = 304;
const TINY_FROM = 184;

export const editorFooterFit = (width: number): EditorFooterFit => {
  if (width >= FULL_FROM) {
    return "full";
  }
  if (width >= COMPACT_FROM) {
    return "compact";
  }
  if (width >= NARROW_FROM) {
    return "narrow";
  }
  return width >= TINY_FROM ? "tiny" : "mini";
};
