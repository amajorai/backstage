import { expect, test } from "bun:test";
import {
  openEditorFor,
  registerOpenEditor,
  whenEditorOpens,
} from "@/studio/lib/open-editors";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";

const LONG_MS = 5000;
/** Only its identity counts here. */
const editor = () => ({}) as VideoEditorStore;

test("an editor that is open already is there at once", async () => {
  const store = editor();
  const close = registerOpenEditor("open", store);
  expect(await whenEditorOpens("open", LONG_MS)).toBe(store);
  close();
  expect(openEditorFor("open")).toBeUndefined();
});

test("everyone who waits gets the editor when it opens", async () => {
  const waiting = [
    whenEditorOpens("later", LONG_MS),
    whenEditorOpens("later", LONG_MS),
  ];
  const store = editor();
  const closeOther = registerOpenEditor("other", editor());
  const close = registerOpenEditor("later", store);
  expect(await Promise.all(waiting)).toEqual([store, store]);
  close();
  closeOther();
});

test("the wait ends when nothing opens", async () => {
  expect(await whenEditorOpens("never", 5)).toBeNull();
});
