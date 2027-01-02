// The user's styles, shared by every project, in `presets.json`. They come
// only from the user's own videos, so there are none at the start.

import { createPresetStore } from "@/lib/presets/create-preset-store";
import {
  EDIT_STYLE_SCHEMA_VERSION,
  sanitizeEditStyle,
} from "@/studio/presets/edit-style/sanitize";
import type { EditStyle } from "@/studio/presets/edit-style/types";

export const useEditStylesStore = createPresetStore<EditStyle>({
  key: "editStyles",
  label: "Styles",
  schemaVersion: EDIT_STYLE_SCHEMA_VERSION,
  migrations: {},
  sanitize: sanitizeEditStyle,
  seed: () => [],
});
