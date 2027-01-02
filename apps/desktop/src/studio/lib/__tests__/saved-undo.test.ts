import { beforeEach, describe, expect, test } from "bun:test";
import { projectOf } from "@/studio/presets/edit-style/__tests__/samples";
import type { RecordingProject, StudioProject } from "@/studio/types";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { takeSavedUndo, withSavedUndo } = await import(
  "@/studio/lib/saved-undo"
);
const { createVideoEditorStore } = await import(
  "@/studio/stores/video-editor-store"
);

const LABEL = "Apply style";

const changed = (): { before: RecordingProject; after: RecordingProject } => {
  const before = projectOf("How we ship");
  const edit = {
    ...before.edit,
    frame: { ...before.edit.frame, aspect: "9:16" as const },
  };
  return { before, after: withSavedUndo(before, edit, LABEL) };
};

beforeEach(() => fake.reset());

describe("the undo step of a closed video", () => {
  test("is the edit from before, and leaves the project", () => {
    const { before, after } = changed();
    expect(after.edit.frame.aspect).toBe("9:16");
    const taken = takeSavedUndo(after);
    expect(taken.undo?.label).toBe(LABEL);
    expect(taken.undo?.edit).toEqual(before.edit);
    expect("savedUndo" in taken.project).toBe(false);
    expect(taken.project.edit).toEqual(after.edit);
  });

  test("a project without one stays as it is", () => {
    const project = projectOf("How we ship");
    expect(takeSavedUndo(project)).toEqual({ project, undo: null });
  });

  test("an unreadable one does not stop the video from opening", () => {
    const { after } = changed();
    const taken = takeSavedUndo({
      ...after,
      savedUndo: { schemaVersion: 999, edit: after.edit, label: LABEL },
    });
    expect(taken.undo).toBeNull();
    expect("savedUndo" in taken.project).toBe(false);
  });

  test("is the first step to undo in the editor, and is not saved again", async () => {
    const { before, after } = changed();
    const saved: StudioProject[] = [];
    const editor = createVideoEditorStore({
      projectDir: "/rec/first",
      project: after,
      cursorTrack: null,
      media: {
        display: "display",
        camera: null,
        microphone: null,
        systemAudio: null,
      },
      saveFn: (_dir, project) => {
        saved.push(project);
        return Promise.resolve(project);
      },
      autosaveDelayMs: 60_000,
    });
    const { canUndo, undoLabel, dirty } = editor.getState();
    expect({ canUndo, undoLabel, dirty }).toEqual({
      canUndo: true,
      undoLabel: LABEL,
      dirty: false,
    });
    editor.getState().undo();
    expect(editor.getState().edit).toEqual(before.edit);
    expect(editor.getState().canUndo).toBe(false);
    await editor.getState().save();
    expect(saved.at(-1)?.edit.frame.aspect).toBe(before.edit.frame.aspect);
    expect(saved.at(-1)?.savedUndo).toBeUndefined();
  });
});
