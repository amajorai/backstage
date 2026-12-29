import { describe, expect, test } from "bun:test";
import { titleBarFit } from "./title-bar-fit";

describe("titleBarFit", () => {
  test("gives way step by step as the bar gets narrower", () => {
    expect(titleBarFit(1416)).toBe("centered");
    expect(titleBarFit(1256)).toBe("centered");
    expect(titleBarFit(1000)).toBe("flowing");
    // The smallest window of the app: 900 px less the page's padding
    expect(titleBarFit(876)).toBe("tight");
    expect(titleBarFit(744)).toBe("tight");
    expect(titleBarFit(616)).toBe("stacked");
  });
});
