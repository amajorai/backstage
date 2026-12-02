// Lets one native dialog of a kind be up at a time (the "Import video" file
// dialog): a fast double click must not open two.

/** Closes the dialog's slot. Safe to call more than once. */
export type ReleaseDialog = () => void;

/**
 * Returns `claim`: it takes the slot and returns its release, or returns
 * null while another claim holds it. A release only frees its own claim,
 * never a later one.
 */
export const createDialogGuard = (): (() => ReleaseDialog | null) => {
  let held = false;
  return () => {
    if (held) {
      return null;
    }
    held = true;
    let owned = true;
    return () => {
      if (owned) {
        owned = false;
        held = false;
      }
    };
  };
};
