// A style put together from others: one part is taken over as a whole, with
// what it was seen in. Pure.

import type { Preset } from "@/lib/presets/preset-collection";
import type {
  EditStyle,
  StylePartKey,
} from "@/studio/presets/edit-style/types";

/** The other styles that have this part. */
export const stylesWithPart = (
  styles: readonly Preset<EditStyle>[],
  part: StylePartKey,
  exceptId: string
): Preset<EditStyle>[] =>
  styles.filter(({ id, value }) => id !== exceptId && value[part]);

/** The style with this part of another one, switched on. */
export const takePart = (
  style: EditStyle,
  part: StylePartKey,
  from: EditStyle
): EditStyle => {
  const taken = from[part];
  return taken
    ? {
        ...style,
        // The user chose it, so an update from the videos leaves it alone.
        [part]: { ...structuredClone(taken), on: true, changed: true },
      }
    : style;
};
