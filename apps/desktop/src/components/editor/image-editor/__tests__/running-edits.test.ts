import { expect, test } from "bun:test";
import {
  beginEdit,
  endEdit,
} from "@/components/editor/image-editor/use-ai-edits";
import { createEditorStore } from "@/stores/use-editor-store";

test("one AI edit at a time in a project, other projects are free", () => {
  const one = createEditorStore();
  const other = createEditorStore();
  expect(beginEdit(one)).toBe(true);
  expect(beginEdit(one)).toBe(false);
  expect(beginEdit(other)).toBe(true);
  endEdit(one);
  expect(beginEdit(one)).toBe(true);
  expect(beginEdit(other)).toBe(false);
  endEdit(one);
  endEdit(other);
});
