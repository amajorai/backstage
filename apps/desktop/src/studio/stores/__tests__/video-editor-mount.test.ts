import { describe, expect, test } from "bun:test";
import { mountVideoEditor } from "@/studio/stores/video-editor-autosave";
import { AUTOSAVE_DELAY_MS } from "@/studio/stores/video-editor-store";
import {
  advance,
  installManualClock,
  settle,
  setup,
} from "./video-editor-store-fixtures";

// Strict mode (the development build) mounts a new editor, unmounts it and
// mounts it again with the same store.

installManualClock();

describe("mounting an editor", () => {
  test("a store that is mounted again still saves", async () => {
    const { store, saves } = setup();
    mountVideoEditor(store)();
    expect(store.getState().closed).toBe(true);
    const unmount = mountVideoEditor(store);
    expect(store.getState().closed).toBe(false);
    store.getState().updateFrame({ padding: 0.2 });
    advance(AUTOSAVE_DELAY_MS);
    await settle();
    expect(saves).toHaveLength(1);
    store.getState().updateFrame({ padding: 0.3 });
    unmount();
    await settle();
    expect(saves.at(-1)?.project.edit.frame.padding).toBe(0.3);
    expect(store.getState().dirty).toBe(false);
  });

  test("a change made while it was unmounted is saved after the mount", async () => {
    const { store, saves } = setup();
    mountVideoEditor(store)();
    store.getState().updateFrame({ padding: 0.2 });
    advance(AUTOSAVE_DELAY_MS * 2);
    await settle();
    expect(saves).toHaveLength(0);
    mountVideoEditor(store);
    advance(AUTOSAVE_DELAY_MS);
    await settle();
    expect(saves).toHaveLength(1);
    expect(saves[0].project.edit.frame.padding).toBe(0.2);
  });
});
