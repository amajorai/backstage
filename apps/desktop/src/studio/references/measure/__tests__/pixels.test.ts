import { describe, expect, test } from "bun:test";
import {
  deviation,
  median,
  quantile,
  spreadOver,
} from "@/studio/references/measure/numbers";
import {
  agreedColour,
  ColourTally,
  cutOut,
  pixelAt,
  toHex,
} from "@/studio/references/measure/pixels";
import { createImage } from "./synthetic";

describe("numbers", () => {
  test("takes the middle and the spread of a list", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([])).toBe(0);
    expect(quantile([0, 10], 0.25)).toBe(2.5);
    expect(deviation([2, 4])).toBe(1);
  });

  test("spreads a choice over a list with both ends", () => {
    expect(spreadOver([0, 1, 2, 3, 4, 5, 6, 7, 8], 3)).toEqual([0, 4, 8]);
    expect(spreadOver([1, 2], 5)).toEqual([1, 2]);
  });
});

describe("colours", () => {
  test("gives the most used colours and keeps close shades together", () => {
    const tally = new ColourTally();
    for (let index = 0; index < 60; index += 1) {
      tally.add(250, 250, 250 - (index % 3));
    }
    for (let index = 0; index < 40; index += 1) {
      tally.add(10, 20, 30);
    }
    const top = tally.top(5);
    expect(top).toHaveLength(2);
    expect(top[0].share).toBeCloseTo(0.6);
    expect(toHex(top[1].colour)).toBe("#0a141e");
  });

  test("agrees on the colour most votes are close to", () => {
    const agreed = agreedColour([
      { colour: [250, 0, 0], weight: 1 },
      { colour: [240, 10, 0], weight: 1 },
      { colour: [0, 0, 250], weight: 1 },
    ]);
    expect(agreed?.share).toBeCloseTo(2 / 3);
    expect(agreed?.colour[0]).toBe(245);
    expect(agreedColour([])).toBeNull();
  });

  test("cuts a part out of a picture", () => {
    const image = createImage((x, y) => [x, y, 0], 10, 8);
    const part = cutOut(image, { left: 2, top: 3, right: 6, bottom: 5 });
    expect([part.width, part.height]).toEqual([4, 2]);
    expect(pixelAt(part, 1, 1)).toEqual([3, 4, 0]);
  });
});
