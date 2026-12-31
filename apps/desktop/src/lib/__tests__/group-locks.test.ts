import { expect, test } from "bun:test";
import { withGroupLocks } from "@/lib/group-locks";
import { group, rect } from "./layer-fixtures";

const box = (id: string, groupId?: string) =>
  rect(id, 0, 0, 10, 10, groupId ? { groupId } : {});

test("a locked group locks all in it, also in a group inside it, and nothing else", () => {
  const locked = withGroupLocks([
    box("out"),
    group("G", { locked: true }),
    box("in", "G"),
    group("H", { groupId: "G" }),
    box("deep", "H"),
  ]);
  expect(locked.filter((l) => l.locked).map((l) => l.id)).toEqual([
    "G",
    "in",
    "H",
    "deep",
  ]);
});

test("without a locked group the layers stay the same array", () => {
  const layers = [group("G"), box("in", "G"), box("out")];
  expect(withGroupLocks(layers)).toBe(layers);
});
