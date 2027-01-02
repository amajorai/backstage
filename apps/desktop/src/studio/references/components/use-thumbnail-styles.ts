// The saved styles that say how a thumbnail looks, for the places that make
// one. A style whose thumbnail part is switched off is not among them.

import { useEffect, useMemo, useState } from "react";
import { useEditStylesStore } from "@/studio/presets/edit-style/edit-style-store";
import type { ThumbnailRule } from "@/studio/presets/edit-style/types";

export const NO_STYLE = "";

export interface ThumbnailStyle {
  id: string;
  name: string;
  rule: ThumbnailRule;
}

export interface ThumbnailStyleChoice {
  styles: readonly ThumbnailStyle[];
  /** Null while none is chosen, or when the chosen one was deleted. */
  chosen: ThumbnailStyle | null;
  choose: (styleId: string) => void;
}

/** `wanted` is false while nothing needs the list, as in a closed dialog. */
export const useThumbnailStyles = (wanted = true): ThumbnailStyleChoice => {
  const presets = useEditStylesStore((state) => state.presets);
  const [styleId, setStyleId] = useState(NO_STYLE);

  useEffect(() => {
    if (wanted) {
      useEditStylesStore
        .getState()
        .load()
        .catch(() => undefined);
    }
  }, [wanted]);

  const styles = useMemo(
    () =>
      presets.flatMap(({ id, name, value: { thumbnail } }) =>
        thumbnail?.on ? [{ id, name, rule: thumbnail.value }] : []
      ),
    [presets]
  );
  return {
    styles,
    chosen: styles.find(({ id }) => id === styleId) ?? null,
    choose: setStyleId,
  };
};
