import { describe, expect, test } from "bun:test";
import { AUTOSAVE_DELAY_MS } from "@/studio/stores/video-editor-store";
import type { Transcript } from "@/studio/types";
import {
  advance,
  deferred,
  installManualClock,
  pendingTimerCount,
  settle,
  setup,
} from "./video-editor-store-fixtures";

installManualClock();

describe("saving", () => {
  test("an edit autosaves after the delay with the current edit and name", async () => {
    const { store, saves } = setup();
    const state = () => store.getState();
    state().updateFrame({ padding: 0.2 });
    state().rename("Renamed");
    advance(AUTOSAVE_DELAY_MS - 1);
    expect(saves).toHaveLength(0);
    advance(1);
    await settle();
    expect(saves).toHaveLength(1);
    expect(saves[0].dir).toBe("/rec/p1");
    expect(saves[0].project.edit.frame.padding).toBe(0.2);
    expect(saves[0].project.name).toBe("Renamed");
    expect(state().saveState).toBe("saved");
    expect(state().dirty).toBe(false);
    expect(state().project.updatedAt).toBe("2026-11-30T00:00:01.000Z");
  });

  test("each new edit pushes the autosave back", async () => {
    const { store, saves } = setup();
    const state = () => store.getState();
    state().updateFrame({ padding: 0.1 });
    advance(AUTOSAVE_DELAY_MS - 100);
    state().updateFrame({ padding: 0.2 });
    advance(AUTOSAVE_DELAY_MS - 100);
    await settle();
    expect(saves).toHaveLength(0);
    advance(100);
    await settle();
    expect(saves).toHaveLength(1);
    expect(saves[0].project.edit.frame.padding).toBe(0.2);
  });

  test("an edit made while saving stays dirty and is saved after", async () => {
    let gate = deferred();
    const { store, saves } = setup({ gate: () => gate.promise });
    const state = () => store.getState();
    state().updateFrame({ padding: 0.1 });
    const first = state().save();
    await settle();
    expect(state().saveState).toBe("saving");
    state().updateFrame({ padding: 0.25 });
    const second = state().save();
    const firstGate = gate;
    gate = deferred();
    firstGate.resolve();
    await settle();
    // The first write finished but held the older edit: a second write runs.
    expect(saves).toHaveLength(2);
    expect(state().dirty).toBe(true);
    gate.resolve();
    await Promise.all([first, second]);
    expect(saves[1].project.edit.frame.padding).toBe(0.25);
    expect(state().dirty).toBe(false);
    expect(state().saveState).toBe("saved");
  });

  test("many saves during one write coalesce into one follow-up write", async () => {
    let gate = deferred();
    const { store, saves } = setup({ gate: () => gate.promise });
    const state = () => store.getState();
    state().updateFrame({ padding: 0.1 });
    const calls = [state().save()];
    await settle();
    calls.push(state().save(), state().save(), state().save());
    const firstGate = gate;
    gate = deferred();
    gate.resolve();
    firstGate.resolve();
    await Promise.all(calls);
    expect(saves).toHaveLength(2);
  });

  test("dispose during a save waits until the newer edit is written too", async () => {
    let gate = deferred();
    const { store, saves } = setup({ gate: () => gate.promise });
    const state = () => store.getState();
    state().updateFrame({ padding: 0.1 });
    const first = state().save();
    await settle();
    state().updateFrame({ padding: 0.25 });
    let isClosed = false;
    const closing = state()
      .dispose()
      .then(() => {
        isClosed = true;
      });
    const firstGate = gate;
    gate = deferred();
    firstGate.resolve();
    await settle();
    // Only the older edit is on disk: whoever closes the editor must wait.
    expect(isClosed).toBe(false);
    gate.resolve();
    await Promise.all([first, closing]);
    expect(saves.at(-1)?.project.edit.frame.padding).toBe(0.25);
    expect(state().dirty).toBe(false);
  });

  test("a failed save reports the error and keeps the changes dirty", async () => {
    const gate = deferred();
    const { store } = setup({ gate: () => gate.promise });
    const state = () => store.getState();
    state().updateFrame({ padding: 0.1 });
    const saving = state().save();
    gate.reject(new Error("disk full"));
    await saving;
    expect(state().saveState).toBe("error");
    expect(state().saveError).toBe("disk full");
    expect(state().dirty).toBe(true);
  });

  test("dispose writes pending changes at once and leaves no timer behind", async () => {
    const { store, saves } = setup();
    store.getState().updateFrame({ padding: 0.3 });
    expect(pendingTimerCount()).toBe(1);
    await store.getState().dispose();
    expect(saves).toHaveLength(1);
    expect(saves[0].project.edit.frame.padding).toBe(0.3);
    expect(pendingTimerCount()).toBe(0);
    await store.getState().dispose();
    expect(saves).toHaveLength(1);
  });

  test("dispose of an unchanged project writes nothing", async () => {
    const { store, saves } = setup();
    await store.getState().dispose();
    expect(saves).toHaveLength(0);
  });
});

describe("a closed editor", () => {
  const transcript: Transcript = {
    source: "microphone",
    model: { engine: "fake-asr", name: "Fake", version: "1" },
    createdAt: "2026-12-01T00:00:00.000Z",
    words: [],
  };

  test("never saves again, whatever still changes it", async () => {
    const { store, saves } = setup();
    const state = () => store.getState();
    state().updateFrame({ padding: 0.1 });
    await state().dispose();
    expect(saves).toHaveLength(1);
    // A job, an agent tool or a session that still holds the editor.
    state().setTranscript(transcript);
    state().updateFrame({ padding: 0.3 });
    state().rename("Late");
    expect(pendingTimerCount()).toBe(0);
    await state().save();
    advance(AUTOSAVE_DELAY_MS * 2);
    await settle();
    await state().dispose();
    expect(saves).toHaveLength(1);
  });

  test("writes nothing after a change that came during the last save", async () => {
    const gate = deferred();
    const { store, saves } = setup({ gate: () => gate.promise });
    const state = () => store.getState();
    state().updateFrame({ padding: 0.1 });
    const closing = state().dispose();
    await settle();
    state().setTranscript(transcript);
    const asked = state().save();
    gate.resolve();
    await Promise.all([closing, asked]);
    advance(AUTOSAVE_DELAY_MS * 2);
    await settle();
    expect(saves).toHaveLength(1);
  });
});
