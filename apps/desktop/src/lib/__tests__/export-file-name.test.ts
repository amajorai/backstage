import { describe, expect, test } from "bun:test";
import {
  fileInFolder,
  pagePath,
  safeFileStem,
} from "@/lib/export-file-name";

describe("folder export file names", () => {
  test("a slash in the project name stays in the picked folder", () => {
    // Before, `Q3/Q4 deck` made `C:/out/Q3/Q4 deck_page_01.png`: a subfolder
    // that does not exist and that the fs scope does not allow.
    expect(pagePath("C:\\out", "Q3/Q4 deck", 0, "png")).toBe(
      "C:\\out/Q3_Q4 deck_page_01.png"
    );
    expect(pagePath("/home/a/out", "a\\b", 11, "jpeg")).toBe(
      "/home/a/out/a_b_page_12.jpeg"
    );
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

  test("an empty or missing name falls back to export", () => {
    expect(safeFileStem(undefined)).toBe("export");
    expect(safeFileStem("   ")).toBe("export");
    expect(safeFileStem("...")).toBe("export");
    expect(pagePath("/out", undefined, 0, "gif")).toBe(
      "/out/export_page_01.gif"
    );
  });

  test("a picked folder that ends in a separator gets no double separator", () => {
    expect(fileInFolder("C:\\out\\", "a.png")).toBe("C:\\out/a.png");
    expect(fileInFolder("/out/", "a.png")).toBe("/out/a.png");
    expect(fileInFolder("/", "a.png")).toBe("/a.png");
  });
});
