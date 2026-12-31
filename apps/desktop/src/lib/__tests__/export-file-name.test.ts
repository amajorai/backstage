import { describe, expect, test } from "bun:test";
import {
  createStemPicker,
  fileInFolder,
  freeStem,
  pageFileName,
  safeFileStem,
} from "@/lib/export-file-name";

/** The stems of one export into a folder that holds `inFolder`. */
const stemsOf = async (names: string[], inFolder: string[] = []) => {
  const pick = createStemPicker(names);
  const stems: string[] = [];
  for (const name of names) {
    stems.push(
      await pick(name, (stem) => Promise.resolve(!inFolder.includes(stem)))
    );
  }
  return stems;
};

describe("folder export file names", () => {
  test("a slash in the project name stays in the picked folder", () => {
    // Before, `Q3/Q4 deck` made `C:/out/Q3/Q4 deck_page_01.png`: a subfolder
    // that does not exist and that the fs scope does not allow.
    expect(safeFileStem("Q3/Q4 deck")).toBe("Q3_Q4 deck");
    expect(safeFileStem("a\\b")).toBe("a_b");
  });

  test("a page has its number behind the name", () => {
    expect(pageFileName("Deck", 0, "png")).toBe("Deck_page_01.png");
    expect(pageFileName("Deck (2)", 11, "jpeg")).toBe("Deck (2)_page_12.jpeg");
  });

  test("characters Windows refuses in a file name become underscores", () => {
    expect(safeFileStem('Intro: "Why?" <draft>|*%')).toBe(
      "Intro_ _Why__ _draft____"
    );
    expect(safeFileStem("tab\there\nline")).toBe("tab_here_line");
  });

  test("trailing dots and spaces, which Windows drops, are removed", () => {
    expect(safeFileStem("Final cut. . ")).toBe("Final cut");
  });

  test("a name Windows keeps for a device gets an underscore", () => {
    expect(safeFileStem("CON")).toBe("CON_");
    expect(safeFileStem("nul.v2")).toBe("nul_.v2");
    expect(safeFileStem("com1")).toBe("com1_");
    expect(safeFileStem("Console")).toBe("Console");
    expect(safeFileStem("COM10")).toBe("COM10");
    expect(safeFileStem("My con")).toBe("My con");
  });

  test("an empty or missing name falls back to export", () => {
    expect(safeFileStem(undefined)).toBe("export");
    expect(safeFileStem("   ")).toBe("export");
    expect(safeFileStem("...")).toBe("export");
  });

  test("images with the same name each get their own file", async () => {
    expect(
      await stemsOf(["AI Generated", "AI Generated", "AI Generated"])
    ).toEqual(["AI Generated", "AI Generated (2)", "AI Generated (3)"]);
    // One file on Windows and macOS
    expect(await stemsOf(["Cat", "cat"])).toEqual(["Cat", "cat (2)"]);
    // Different names that become the same file name
    expect(await stemsOf(["a/b", "a:b", ""])).toEqual([
      "a_b",
      "a_b (2)",
      "export",
    ]);
  });

  test("an added number never takes the name of another image", async () => {
    expect(await stemsOf(["a", "a", "a (2)"])).toEqual(["a", "a (3)", "a (2)"]);
  });

  test("a name that is in the folder gets the next free number", async () => {
    const isFree = (stem: string) => !["a", "a (2)"].includes(stem);
    expect(await freeStem("a", isFree)).toBe("a (3)");
    expect(await freeStem("b", isFree)).toBe("b");
    // The same two images a second time
    expect(await stemsOf(["a", "a"], ["a", "a (2)"])).toEqual([
      "a (3)",
      "a (4)",
    ]);
  });

  test("a picked folder that ends in a separator gets no double separator", () => {
    expect(fileInFolder("C:\\out\\", "a.png")).toBe("C:\\out/a.png");
    expect(fileInFolder("/out/", "a.png")).toBe("/out/a.png");
    expect(fileInFolder("/", "a.png")).toBe("/a.png");
  });
});
