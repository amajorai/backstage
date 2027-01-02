import { describe, expect, test } from "bun:test";
import { joinLines } from "@/studio/references/text-finder/join-lines";

const TYPE = { left: 0, top: 10, right: 40, bottom: 30 };

describe("one area per line", () => {
  test("joins words next to each other, in any order", () => {
    const on = { left: 48, top: 16, right: 70, bottom: 31 };
    const video = { left: 78, top: 9, right: 120, bottom: 29 };
    const line = { left: 0, top: 9, right: 120, bottom: 31 };
    expect(joinLines([video, TYPE, on])).toEqual([line]);
  });

  test("keeps lines below each other apart", () => {
    const below = { left: 0, top: 28, right: 60, bottom: 48 };
    expect(joinLines([below, TYPE])).toEqual([TYPE, below]);
  });

  test("keeps words with a wide space between apart", () => {
    const far = { left: 70, top: 10, right: 110, bottom: 30 };
    expect(joinLines([far, TYPE])).toEqual([TYPE, far]);
  });

  test("keeps a small word next to a large title apart", () => {
    const title = { left: 45, top: 0, right: 200, bottom: 60 };
    expect(joinLines([TYPE, title])).toEqual([title, TYPE]);
  });

  test("puts a word in the line it fits best", () => {
    const upper = { left: 0, top: 0, right: 40, bottom: 20 };
    const lower = { left: 1, top: 12, right: 40, bottom: 32 };
    const word = { left: 44, top: 7, right: 80, bottom: 27 };
    expect(joinLines([upper, lower, word])).toEqual([
      upper,
      { left: 1, top: 7, right: 80, bottom: 32 },
    ]);
  });

  test("does not change what it is given", () => {
    const first = { ...TYPE };
    joinLines([first, { left: 44, top: 8, right: 90, bottom: 32 }]);
    expect(first).toEqual(TYPE);
  });

  test("gives nothing for nothing", () => {
    expect(joinLines([])).toEqual([]);
  });
});
