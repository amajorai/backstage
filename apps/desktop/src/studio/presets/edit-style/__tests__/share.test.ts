import { describe, expect, test } from "bun:test";
import { videoOf } from "@/studio/presets/edit-style/__tests__/samples";
import { buildEditStyle } from "@/studio/presets/edit-style/build";
import {
  exportEditStyle,
  importEditStyle,
  StyleFileError,
} from "@/studio/presets/edit-style/share";

const value = buildEditStyle("liked", [videoOf("a"), videoOf("b")]);

describe("a style as a file", () => {
  test("comes back with the same rules, without where it came from", () => {
    const text = exportEditStyle({ name: "Quick cuts", value });
    expect(text).not.toContain("Video a");
    expect(text).not.toContain("liked");
    const back = importEditStyle(text);
    expect(back.name).toBe("Quick cuts");
    expect(back.value.pace?.value).toEqual(value.pace?.value);
    expect(back.value.captions?.value).toEqual(value.captions?.value);
    expect(back.value.titles?.value).toEqual(value.titles?.value);
    expect(back.value.layout?.value).toEqual(value.layout?.value);
  });

  test("does not say which parts were changed by hand", () => {
    const { pace, zooms } = buildEditStyle("liked", [
      videoOf("a", { zooms: {} }),
    ]);
    if (!(pace && zooms)) {
      throw new Error("a part is missing");
    }
    const text = exportEditStyle({
      name: "Mine",
      value: { ...value, pace: { ...pace, changed: true }, zooms },
    });
    expect(text).not.toContain("changed");
    const back = importEditStyle(text);
    expect(back.value.pace?.changed).toBeUndefined();
    expect(back.value.zooms?.value).toEqual(zooms.value);
  });

  test("never carries or reads a picture on this computer", () => {
    if (!value.layout) {
      throw new Error("no layout");
    }
    const { frame } = value.layout.value;
    const pictured = {
      ...value,
      layout: {
        ...value.layout,
        value: {
          ...value.layout.value,
          frame: {
            ...frame,
            background: {
              type: "image",
              path: "C:/Users/me/desk.png",
              blur: 0,
            } as const,
          },
        },
      },
    };
    expect(exportEditStyle({ name: "Desk", value: pictured })).not.toContain(
      "desk.png"
    );
    const text = JSON.stringify({
      format: "backstage-style",
      schemaVersion: 1,
      style: pictured,
    });
    const back = importEditStyle(text);
    expect(back.name).toBe("Imported style");
    expect(back.value.layout?.value.frame.background).toEqual({ type: "none" });
  });

  test("says in plain words why a file cannot be used", () => {
    for (const text of ["", "[]", "{}", '{"format":"other"}']) {
      expect(() => importEditStyle(text)).toThrow("not a Backstage style");
    }
    expect(() =>
      importEditStyle('{"format":"backstage-style","schemaVersion":99}')
    ).toThrow("newer version");
    expect(() =>
      importEditStyle('{"format":"backstage-style","schemaVersion":1}')
    ).toThrow(StyleFileError);
  });
});
