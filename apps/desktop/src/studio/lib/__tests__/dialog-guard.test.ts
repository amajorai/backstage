import { describe, expect, test } from "bun:test";
import { createDialogGuard } from "@/studio/lib/dialog-guard";

describe("createDialogGuard", () => {
  test("a second claim waits until the first is released", () => {
    const claim = createDialogGuard();
    const first = claim();
    expect(first).not.toBeNull();
    expect(claim()).toBeNull();
    first?.();
    expect(claim()).not.toBeNull();
  });

  test("a late release never frees a later claim", () => {
    const claim = createDialogGuard();
    const first = claim();
    first?.();
    const second = claim();
    expect(second).not.toBeNull();
    // The first import ends while the second dialog is up.
    first?.();
    expect(claim()).toBeNull();
    second?.();
    expect(claim()).not.toBeNull();
  });

  test("guards are independent", () => {
    const one = createDialogGuard();
    const two = createDialogGuard();
    expect(one()).not.toBeNull();
    expect(two()).not.toBeNull();
  });
});
