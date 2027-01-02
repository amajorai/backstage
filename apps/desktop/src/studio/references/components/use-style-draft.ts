// Edits to a style: shown at once, saved a moment after the last change so
// a slider drag is one write, and also saved when the editor is closed.

import { useCallback, useEffect, useRef, useState } from "react";
import { runPresetTask } from "@/components/presets/run-preset-task";
import type { Preset } from "@/lib/presets/preset-collection";
import { useEditStylesStore } from "@/studio/presets/edit-style/edit-style-store";
import type { EditStyle } from "@/studio/presets/edit-style/types";

const SAVE_AFTER_MS = 400;

type StyleRecipe = (style: EditStyle) => EditStyle;

export const useStyleDraft = ({ id, value }: Preset<EditStyle>) => {
  const [draft, setDraft] = useState<EditStyle | null>(null);
  const unsaved = useRef<EditStyle | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const save = useCallback(async () => {
    window.clearTimeout(timer.current);
    const next = unsaved.current;
    if (!next) {
      return;
    }
    unsaved.current = null;
    await runPresetTask(async () => {
      await useEditStylesStore.getState().replaceValue(id, next);
    }, "The style could not be saved");
    // A change made while this one was written is still on its way.
    if (!unsaved.current) {
      setDraft(null);
    }
  }, [id]);

  const saveNow = useCallback(() => {
    save().catch(() => undefined);
  }, [save]);

  useEffect(() => saveNow, [saveNow]);

  const change = (recipe: StyleRecipe) => {
    const next = recipe(unsaved.current ?? draft ?? value);
    unsaved.current = next;
    setDraft(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(saveNow, SAVE_AFTER_MS);
  };

  return { style: draft ?? value, change };
};
