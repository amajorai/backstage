import type { Picture } from "@/studio/references/text-finder/picture";

type Colour = readonly [red: number, green: number, blue: number];

/** A picture for a test, one pixel at a time. */
export const paint = (
  width: number,
  height: number,
  colourAt: (x: number, y: number) => Colour
): Picture => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set([...colourAt(x, y), 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
};
