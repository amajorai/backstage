// What the user does with a saved style besides editing it: copy it, save it
// as a file, and bring one in from a file.

import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { safeFileStem } from "@/lib/export-file-name";
import {
  MAX_PRESET_NAME_LENGTH,
  type Preset,
} from "@/lib/presets/preset-collection";
import { useEditStylesStore } from "@/studio/presets/edit-style/edit-style-store";
import {
  exportEditStyle,
  importEditStyle,
  STYLE_FILE_ENDING,
} from "@/studio/presets/edit-style/share";
import type { EditStyle } from "@/studio/presets/edit-style/types";

const COPY_ENDING = " copy";

const withEnding = (name: string, ending: string): string =>
  `${name.slice(0, MAX_PRESET_NAME_LENGTH - ending.length).trimEnd()}${ending}`;

/** The name itself, or "Name 2", "Name 3" when another style has it. */
export const freeStyleName = (
  styles: readonly Preset<EditStyle>[],
  name: string
): string => {
  const taken = new Set(styles.map((style) => style.name));
  const own = withEnding(name.trim(), "");
  let free = own;
  for (let n = 2; taken.has(free); n++) {
    free = withEnding(own, ` ${n}`);
  }
  return free;
};

/** Saves a style under the first free name. */
export const addStyle = async (
  name: string,
  value: EditStyle
): Promise<Preset<EditStyle>> => {
  await useEditStylesStore.getState().load();
  const { presets, add } = useEditStylesStore.getState();
  return await add(freeStyleName(presets, name), value);
};

export const copyStyle = (
  name: string,
  value: EditStyle
): Promise<Preset<EditStyle>> =>
  addStyle(withEnding(name, COPY_ENDING), structuredClone(value));

/** Asks where to save, and returns that place; null when nothing was picked. */
export const saveStyleFile = async (style: {
  name: string;
  value: EditStyle;
}): Promise<string | null> => {
  const path = await save({
    title: "Save this style as a file",
    defaultPath: `${safeFileStem(style.name, "style")}.${STYLE_FILE_ENDING}`,
    filters: [{ name: "Backstage style", extensions: ["json"] }],
  });
  if (!path) {
    return null;
  }
  await writeTextFile(path, exportEditStyle(style));
  return path;
};

/** Asks for a style file and adds it; null when nothing was picked. */
export const openStyleFile = async (): Promise<Preset<EditStyle> | null> => {
  const path = await open({
    title: "Import a style",
    multiple: false,
    directory: false,
    filters: [{ name: "Backstage style", extensions: ["json"] }],
  });
  if (!path) {
    return null;
  }
  const { name, value } = importEditStyle(await readTextFile(path));
  return await addStyle(name, value);
};
