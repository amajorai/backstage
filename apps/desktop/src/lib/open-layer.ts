/**
 * Everything that opens above a page and takes the keys while it is open.
 * Dialogs, drawers, sheets and popovers have the role `dialog`, dropdown and
 * context menus the role `menu`. A list is matched by its slot, because the
 * role `listbox` is also on lists that are always there (the transcript).
 * Layers without a role carry `data-app-layer`.
 */
const LAYERS = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[data-slot="select-content"]',
  '[data-slot="combobox-content"]',
  '[data-slot="lightbox-backdrop"]',
  "[data-app-layer]",
].join(", ");

/** Still in the page while it fades out, but the user has closed it. */
const isClosing = (layer: Element): boolean =>
  layer.hasAttribute("data-closed") ||
  layer.getAttribute("data-state") === "closed";

/** False inside a hidden pane: a tab keeps its dialog while another is shown. */
const isShown = (layer: Element): boolean => layer.getClientRects().length > 0;

/** True while a dialog, menu or any other layer is open on screen. */
export const isLayerOpen = (): boolean =>
  Array.from(document.querySelectorAll(LAYERS)).some(
    (layer) => !isClosing(layer) && isShown(layer)
  );
