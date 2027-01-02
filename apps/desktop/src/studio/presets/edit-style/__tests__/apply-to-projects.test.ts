import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  projectOf,
  videoOf,
} from "@/studio/presets/edit-style/__tests__/samples";
import { buildEditStyle } from "@/studio/presets/edit-style/build";
import type { RecordingProject } from "@/studio/types";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";

// The toast library adds its CSS when it loads if a document exists, so it
// loads before the browser fakes; the sounds ask the window for its theme.
await import("@yusufceng1z/ding-react");
installFakeBrowser();
const fake = await installFakeTauri();
const { NoSpeechTrackError } = await import("@/studio/ai/actions");
const { registerOpenEditor } = await import("@/studio/lib/open-editors");
const { takeSavedUndo } = await import("@/studio/lib/saved-undo");
const { createVideoEditorStore } = await import(
  "@/studio/stores/video-editor-store"
);
const { applyStyleToProjects } = await import(
  "@/studio/presets/edit-style/apply-to-projects"
);

type AiContext = import("@/studio/ai/actions").AiContext;

const style = {
  ...buildEditStyle("liked", [videoOf("a")]),
  pace: null,
  captions: null,
  titles: null,
};
const unused = () => Promise.reject(new Error("not used here"));
const ai: AiContext = {
  engines: {
    vad: { id: "none", analyse: unused },
    transcription: { id: "none", transcribe: unused },
    fillers: { id: "none", detect: unused },
  },
  loadAudio: () => Promise.reject(new NoSpeechTrackError()),
};

const dirOf = (id: string): string => `/recordings/${id}`;
const fileOf = (id: string): string => `${dirOf(id)}/project.json`;
const listed = (id: string) => ({
  id,
  name: `Video ${id}`,
  projectDir: dirOf(id),
});

const addVideo = (id: string): RecordingProject => {
  const project = { ...projectOf(`Video ${id}`), id };
  fake.writeText(fileOf(id), JSON.stringify(project));
  fake.writeText(`${dirOf(id)}/display.mp4`, "video");
  return project;
};

const onDisk = (id: string): RecordingProject =>
  JSON.parse(fake.readText(fileOf(id)));

let closeEditors: (() => void)[] = [];

beforeEach(() => fake.reset());
afterEach(() => {
  for (const close of closeEditors) {
    close();
  }
  closeEditors = [];
});

describe("a style for several videos", () => {
  test("one that fails does not stop the rest", async () => {
    const before = addVideo("a");
    addVideo("c");
    const written: string[] = [];
    const steps: number[] = [];
    const results = await applyStyleToProjects(
      ["a", "gone", "c"].map(listed),
      style,
      {
        ai,
        onProgress: (done) => steps.push(done),
        onWritten: (id) => {
          written.push(id);
          return Promise.resolve();
        },
      }
    );
    expect(results.map(({ projectId, status }) => [projectId, status])).toEqual(
      [
        ["a", "applied"],
        ["gone", "failed"],
        ["c", "applied"],
      ]
    );
    expect(results[1].note).toBeTruthy();
    expect(written).toEqual(["a", "c"]);
    expect(steps).toEqual([0, 1, 2, 3]);

    const { project, undo } = takeSavedUndo(onDisk("a"));
    expect(project.edit.frame.aspect).toBe("9:16");
    expect(undo?.edit.frame.aspect).toBe(before.edit.frame.aspect);
  });

  test("a video that is like the style already is not written", async () => {
    addVideo("a");
    await applyStyleToProjects([listed("a")], style, { ai });
    const once = fake.readText(fileOf("a"));
    const [again] = await applyStyleToProjects([listed("a")], style, { ai });
    expect(again.status).toBe("same");
    expect(fake.readText(fileOf("a"))).toBe(once);
  });

  test("an open video changes in its editor, as one step", async () => {
    const project = addVideo("a");
    const saved: string[] = [];
    const editor = createVideoEditorStore({
      projectDir: dirOf("a"),
      project,
      cursorTrack: null,
      media: {
        display: "display",
        camera: null,
        microphone: null,
        systemAudio: null,
      },
      saveFn: (_dir, next) => {
        saved.push(next.edit.frame.aspect);
        return Promise.resolve(next);
      },
      autosaveDelayMs: 60_000,
    });
    closeEditors.push(registerOpenEditor("a", editor));
    const [result] = await applyStyleToProjects([listed("a")], style, { ai });
    expect(result.status).toBe("applied");
    expect(saved).toEqual(["9:16"]);
    expect(onDisk("a").savedUndo).toBeUndefined();
    editor.getState().undo();
    expect(editor.getState().edit).toEqual(project.edit);
  });

  test("a video without its recording is left alone", async () => {
    addVideo("a");
    fake.files.delete(`${dirOf("a")}/display.mp4`);
    const before = fake.readText(fileOf("a"));
    const [result] = await applyStyleToProjects([listed("a")], style, { ai });
    expect(result.status).toBe("failed");
    expect(result.note).toContain("missing");
    expect(fake.readText(fileOf("a"))).toBe(before);
  });

  test("stops before the next video", async () => {
    addVideo("a");
    addVideo("b");
    let asked = 0;
    const results = await applyStyleToProjects(["a", "b"].map(listed), style, {
      ai,
      isStopped: () => {
        asked += 1;
        return asked > 1;
      },
    });
    expect(results.map(({ projectId }) => projectId)).toEqual(["a"]);
    expect(onDisk("b").savedUndo).toBeUndefined();
  });
});
