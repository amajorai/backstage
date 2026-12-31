// File names for the image exporter's folder exports. The fs plugin may write
// only the files directly inside the folder the user picked (the dialog adds
// `<folder>/*` to the fs scope), so a project name with a slash, which made a
// subfolder path, or with a character Windows refuses, made the write fail.

const UNSAFE_FILE_CHARS = /[/\\?%*:|"<>]/g;
const TRAILING_DOTS_AND_SPACES = /[. ]+$/;
// Windows keeps these for devices, also with an extension: "con.png"
const RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?= *(?:\.|$))/i;
const TRAILING_SEPARATORS = /[\\/]+$/;

/** "CON" gives "CON_": Windows makes no file with a device name. */
export const avoidReservedName = (stem: string): string =>
  stem.replace(RESERVED_NAME, "$&_");

/** A project name as a file name stem: reserved and control characters become `_`. */
export const safeFileStem = (
  name: string | undefined,
  fallback = "export"
): string => {
  let stem = "";
  for (const char of name ?? "") {
    stem += char.charCodeAt(0) < 32 ? "_" : char;
  }
  return avoidReservedName(
    stem
      .replace(UNSAFE_FILE_CHARS, "_")
      .trim()
      .replace(TRAILING_DOTS_AND_SPACES, "") || fallback
  );
};

/** The first free one of "Name", "Name (2)", "Name (3)" and so on. */
export const freeStem = async (
  stem: string,
  isFree: (candidate: string) => boolean | Promise<boolean>
): Promise<string> => {
  let candidate = stem;
  for (let n = 2; !(await isFree(candidate)); n++) {
    candidate = `${stem} (${n})`;
  }
  return candidate;
};

/**
 * Picks the file name stem of each image of one export, so no file replaces
 * another one of the export. `isFree` says whether the folder has room for a
 * stem. Windows and macOS see "Cat" and "cat" as the same file.
 */
export const createStemPicker = (names: readonly string[]) => {
  const wanted = new Set(names.map((name) => safeFileStem(name).toLowerCase()));
  const taken = new Set<string>();
  return async (
    name: string,
    isFree: (candidate: string) => Promise<boolean>
  ): Promise<string> => {
    const own = safeFileStem(name);
    const stem = await freeStem(own, (candidate) => {
      const key = candidate.toLowerCase();
      // Leave a name that another image already has to that image
      const isOfAnother = candidate !== own && wanted.has(key);
      return !(taken.has(key) || isOfAnother) && isFree(candidate);
    });
    taken.add(stem.toLowerCase());
    return stem;
  };
};

/** `<folder>/<fileName>`, also when the picked folder ends in a separator. */
export const fileInFolder = (folder: string, fileName: string): string =>
  `${folder.replace(TRAILING_SEPARATORS, "")}/${fileName}`;

/** `<stem>_page_01.png` for page 0 of an export of several pages. */
export const pageFileName = (
  stem: string,
  pageIndex: number,
  extension: string
): string =>
  `${stem}_page_${String(pageIndex + 1).padStart(2, "0")}.${extension}`;
