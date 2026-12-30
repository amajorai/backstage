// File names for the image exporter's folder exports. The fs plugin may write
// only the files directly inside the folder the user picked (the dialog adds
// `<folder>/*` to the fs scope), so a project name with a slash, which made a
// subfolder path, or with a character Windows refuses, made the write fail.

const UNSAFE_FILE_CHARS = /[/\\?%*:|"<>]/g;
const TRAILING_DOTS_AND_SPACES = /[. ]+$/;
const TRAILING_SEPARATORS = /[\\/]+$/;

/** A project name as a file name stem: reserved and control characters become `_`. */
export const safeFileStem = (
  name: string | undefined,
  fallback = "export"
): string => {
  let stem = "";
  for (const char of name ?? "") {
    stem += char.charCodeAt(0) < 32 ? "_" : char;
  }
  return (
    stem
      .replace(UNSAFE_FILE_CHARS, "_")
      .trim()
      .replace(TRAILING_DOTS_AND_SPACES, "") || fallback
  );
};

/**
 * One file name stem per name, in order. A stem that is taken gets " (2)",
 * " (3)" and so on, so no file of an export replaces another one. Windows and
 * macOS see "Cat" and "cat" as the same file.
 */
export const uniqueFileStems = (names: readonly string[]): string[] => {
  const stems = names.map((name) => safeFileStem(name));
  const wanted = new Set(stems.map((stem) => stem.toLowerCase()));
  const taken = new Set<string>();
  return stems.map((stem) => {
    let unique = stem;
    let key = unique.toLowerCase();
    for (let n = 2; taken.has(key); n++) {
      unique = `${stem} (${n})`;
      key = unique.toLowerCase();
      // Leave a name that another image already has to that image
      if (wanted.has(key)) {
        key = stem.toLowerCase();
      }
    }
    taken.add(key);
    return unique;
  });
};

/** `<folder>/<fileName>`, also when the picked folder ends in a separator. */
export const fileInFolder = (folder: string, fileName: string): string =>
  `${folder.replace(TRAILING_SEPARATORS, "")}/${fileName}`;

/** `<folder>/<name>_page_01.png` for page 0 of a multi-page export. */
export const pagePath = (
  folder: string,
  name: string | undefined,
  pageIndex: number,
  extension: string
): string =>
  fileInFolder(
    folder,
    `${safeFileStem(name)}_page_${String(pageIndex + 1).padStart(2, "0")}.${extension}`
  );
