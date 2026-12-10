import { invoke } from "@tauri-apps/api/core";

export interface PickFolderOptions {
  /** The title of the dialog. */
  title?: string | undefined;
  /** The folder the dialog starts in. */
  defaultPath?: string | null | undefined;
}

/**
 * Asks the user for a folder in a dialog Rust opens (`pick_folder` in
 * `src-tauri/src/folder_picks.rs`). Rust refuses a folder too broad to open
 * to the app, such as the whole home folder, `AppData` or a drive, tells the
 * user to pick a narrower one and opens the dialog again. The dialog
 * plugin's own `open` does not pick folders. `null` when the user closed
 * the dialog.
 */
export const pickFolder = (
  options: PickFolderOptions = {}
): Promise<string | null> =>
  invoke<string | null>("pick_folder", {
    title: options.title ?? null,
    defaultPath: options.defaultPath ?? null,
  });
