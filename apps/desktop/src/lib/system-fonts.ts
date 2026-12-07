// The font families the editor offers: the ones installed on the computer.
//
// The desktop app asks its Rust side (`list_system_fonts`), which reads the
// system font folders. It never calls the browser's `queryLocalFonts`: that
// call makes the webview ask the user for permission ("wants to use the fonts
// on your computer"), and WKWebView on macOS does not have it at all. Only a
// page outside the desktop app (the web demo, a plain browser tab) uses
// `queryLocalFonts`, and the short FALLBACK_FONTS list comes last.

import { invoke, isTauri } from "@tauri-apps/api/core";

/** What the picker offers when no installed font could be read. */
export const FALLBACK_FONTS: readonly string[] = [
  "Inter",
  "Arial",
  "Helvetica",
  "Times New Roman",
  "Georgia",
  "Verdana",
  "Courier New",
  "Impact",
  "Comic Sans MS",
];

interface LocalFontData {
  family: string;
}

type LocalFontsWindow = Window & {
  queryLocalFonts?: () => Promise<LocalFontData[]>;
};

/**
 * One entry per family ignoring case, sorted ignoring case: the order the
 * Rust side gives, so both sources look the same in the picker.
 */
export const sortFamilies = (names: Iterable<string>): string[] => {
  const byKey = new Map<string, string>();
  for (const raw of names) {
    const name = raw.trim();
    const key = name.toLowerCase();
    const kept = byKey.get(key);
    if (name && (kept === undefined || name < kept)) {
      byKey.set(key, name);
    }
  }
  return [...byKey.entries()]
    .sort(([a], [b]) => (a < b ? -1 : Number(a > b)))
    .map(([, name]) => name);
};

/**
 * Outside the desktop app only. Uses the CSS `family` name (e.g. "Arial"),
 * not `fullName` ("Arial Bold"): only the family name works in font-family
 * and canvas `ctx.font`; Bold and Italic are separate toggles.
 */
const queryBrowserFonts = async (): Promise<string[]> => {
  const page = window as LocalFontsWindow;
  if (!page.queryLocalFonts) {
    return [];
  }
  const fonts = await page.queryLocalFonts();
  return sortFamilies(fonts.map((font) => font.family));
};

const readFamilies = async (rescan: boolean): Promise<readonly string[]> => {
  let families: string[];
  if (isTauri()) {
    families = await invoke<string[]>(
      rescan ? "refresh_system_fonts" : "list_system_fonts"
    );
  } else {
    families = await queryBrowserFonts();
  }
  return families.length > 0 ? families : FALLBACK_FONTS;
};

let loading: Promise<readonly string[]> | null = null;
let loaded: readonly string[] | null = null;

/** The list once it has been read, without waiting; null before that. */
export const peekSystemFonts = (): readonly string[] | null => loaded;

/**
 * The installed families, read on first use and then shared by every font
 * list. Never rejects: a failed read gives FALLBACK_FONTS this time and is
 * tried again on the next call.
 */
export const loadSystemFonts = (): Promise<readonly string[]> => {
  if (!loading) {
    loading = readFamilies(false).then(
      (families) => {
        loaded = families;
        return families;
      },
      (error: unknown) => {
        console.warn("Could not read the installed fonts:", error);
        loading = null;
        return FALLBACK_FONTS;
      }
    );
  }
  return loading;
};

/**
 * Reads the installed families again (a font installed while the app runs)
 * and shares the new list. Rejects when the read fails; the earlier list
 * stays.
 */
export const reloadSystemFonts = async (): Promise<readonly string[]> => {
  const families = await readFamilies(true);
  loaded = families;
  loading = Promise.resolve(families);
  return families;
};

/** For tests: forget the shared list. */
export const resetSystemFontsForTests = (): void => {
  loading = null;
  loaded = null;
};
