import { describe, expect, test } from "bun:test";
import { nextMountedImageTabs } from "@/hooks/use-mounted-image-tabs";

const ids = (set: ReadonlySet<string>): string[] => [...set].sort();

describe("which image editors stay mounted", () => {
  test("nothing mounts before an image tab is on screen", () => {
    const none = new Set<string>();
    expect(nextMountedImageTabs(none, ["imgA", "imgB"], ["home"])).toBe(none);
  });

  test("two images in one split mount side by side", () => {
    const next = nextMountedImageTabs(
      new Set(),
      ["imgA", "imgB", "imgC"],
      ["imgA", "imgB"]
    );
    expect(ids(next)).toEqual(["imgA", "imgB"]);
  });

  test("an image out of sight stays mounted, so it never reloads", () => {
    const both = new Set(["imgA", "imgB"]);
    const next = nextMountedImageTabs(both, ["imgA", "imgB"], ["home"]);
    // Same set object: the app does not even re-render for it
    expect(next).toBe(both);
  });

  test("a closed image unmounts and the others stay", () => {
    const next = nextMountedImageTabs(
      new Set(["imgA", "imgB"]),
      ["imgB"],
      ["imgB"]
    );
    expect(ids(next)).toEqual(["imgB"]);
  });

  test("a page or video tab on screen never mounts an image editor", () => {
    const next = nextMountedImageTabs(
      new Set(["imgA"]),
      ["imgA"],
      ["home", "vid", "imgA"]
    );
    expect(ids(next)).toEqual(["imgA"]);
  });

  test("an image shown later joins the ones already mounted", () => {
    const next = nextMountedImageTabs(
      new Set(["imgA"]),
      ["imgA", "imgB"],
      ["imgB"]
    );
    expect(ids(next)).toEqual(["imgA", "imgB"]);
  });
});
