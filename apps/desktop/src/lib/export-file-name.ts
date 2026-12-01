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
