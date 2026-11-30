import { describe, expect, test } from "bun:test";
import { resolveSuggestions } from "./suggestions";

const items = [{ id: "a", label: "Alpha" }];

describe("resolveSuggestions", () => {
  test("treats a plain list as items without class overrides", () => {
    expect(resolveSuggestions(items)).toEqual({ items });
  });

  test("unpacks the object form with its classes", () => {
    expect(
      resolveSuggestions({ items, className: "row", itemClassName: "chip" })
    ).toEqual({ items, className: "row", itemClassName: "chip" });
  });

  test("returns no items when suggestions are missing", () => {
    expect(resolveSuggestions(undefined).items).toEqual([]);
  });
});
