import { beforeEach, describe, expect, test } from "bun:test";
import { videoOf } from "@/studio/presets/edit-style/__tests__/samples";
import { buildEditStyle } from "@/studio/presets/edit-style/build";
import {
  describePart,
  partsOf,
  partsOn,
} from "@/studio/references/components/style-words";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const actions = await import("@/studio/references/style-actions");
const { useEditStylesStore } = await import(
  "@/studio/presets/edit-style/edit-style-store"
);

const value = buildEditStyle("liked", [videoOf("a")]);
const FILE = "/app-data/Quick.backstage-style.json";

beforeEach(() => {
  fake.reset();
  useEditStylesStore.setState({ presets: [], loaded: false, lock: null });
});

describe("the names of styles", () => {
  test("a taken name gets the next number", async () => {
    await actions.addStyle("Quick", value);
    await actions.addStyle("Quick", value);
    await actions.copyStyle("Quick", value);
    await actions.copyStyle("Quick", value);
    expect(
      useEditStylesStore.getState().presets.map(({ name }) => name)
    ).toEqual(["Quick", "Quick 2", "Quick copy", "Quick copy 2"]);
  });

  test("a long name keeps its ending", async () => {
    const long = "x".repeat(60);
    await actions.addStyle(long, value);
    const second = await actions.addStyle(long, value);
    expect(second.name).toBe(`${"x".repeat(58)} 2`);
  });
});

describe("a style file", () => {
  test("is saved and opened as a new style", async () => {
    fake.commands.set("plugin:dialog|save", () => FILE);
    fake.commands.set("plugin:dialog|open", () => FILE);
    const { name } = await actions.addStyle("Quick", value);
    expect(await actions.saveStyleFile({ name, value })).toBe(FILE);
    const opened = await actions.openStyleFile();
    expect(opened?.name).toBe("Quick 2");
    expect(opened?.value.pace?.value).toEqual(value.pace?.value);
  });

  test("does nothing when no file was picked", async () => {
    fake.commands.set("plugin:dialog|save", () => null);
    fake.commands.set("plugin:dialog|open", () => null);
    expect(await actions.saveStyleFile({ name: "Quick", value })).toBeNull();
    expect(await actions.openStyleFile()).toBeNull();
    expect(useEditStylesStore.getState().presets).toEqual([]);
  });
});

describe("a style in words", () => {
  test("names only the parts it has, and which are on", () => {
    const style = {
      ...value,
      layout: null,
      pace: value.pace && { ...value.pace, on: false },
    };
    expect(partsOf(style)).toEqual(["pace", "captions", "titles"]);
    expect(partsOn(style)).toEqual(["captions", "titles"]);
    expect(describePart(style, "layout")).toBeNull();
    expect(describePart(style, "pace")).toContain("cuts a minute");
  });
});
