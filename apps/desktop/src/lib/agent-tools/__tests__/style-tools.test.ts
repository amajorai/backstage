import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { ToolOutcome } from "@/lib/agent-tools/types";
import type { RecordingItem } from "@/studio/lib/recording-library";
import {
  LENGTH_MS,
  projectOf,
  talk,
  videoOf,
} from "@/studio/presets/edit-style/__tests__/samples";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { NoSpeechTrackError } = await import("@/studio/ai/actions");
const { createVideoEditorStore } = await import(
  "@/studio/stores/video-editor-store"
);
const { useEditStylesStore } = await import(
  "@/studio/presets/edit-style/edit-style-store"
);
const { useReferenceCollectionsStore } = await import(
  "@/studio/references/references-store"
);
const { useWatchConsentStore } = await import(
  "@/studio/references/links/watch-consent"
);
const { createStyleHandlers } = await import("@/lib/agent-tools/style");
const { pickRecordings } = await import("@/lib/agent-tools/style-videos-tool");

type StyleToolHost = import("@/lib/agent-tools/style").StyleToolHost;

const PROJECT_DIR = "/rec/first";
const COLLECTION = "liked";
const SAVED_AT = "2027-01-02T00:00:00Z";
const realFetch = globalThis.fetch;
const unused = () => Promise.reject(new Error("not used here"));

const setup = () => {
  const project = projectOf("How we ship");
  project.sources = {
    ...project.sources,
    microphone: { path: "mic.wav", durationMs: LENGTH_MS, offsetMs: 0 },
  };
  project.transcripts = [
    {
      source: "microphone",
      language: "en",
      model: { engine: "fake", name: "Fake", version: "1" },
      createdAt: SAVED_AT,
      words: talk().words,
    },
  ];
  const editor = createVideoEditorStore({
    projectDir: PROJECT_DIR,
    project,
    cursorTrack: null,
    media: {
      display: "display",
      camera: null,
      microphone: null,
      systemAudio: null,
    },
    saveFn: (_dir, saved) => Promise.resolve(saved),
    autosaveDelayMs: 60_000,
  });
  const shown: string[][] = [];
  const host: StyleToolHost = {
    activeVideo: () => ({ projectId: project.id, editor }),
    context: {
      engines: {
        vad: { id: "fake", analyse: unused },
        transcription: { id: "fake", transcribe: unused },
        fillers: { id: "fake", detect: unused },
      },
      loadAudio: () => Promise.reject(new NoSpeechTrackError()),
    },
    loadStill: (referenceId, frame) => {
      shown.push([referenceId, frame]);
      return Promise.resolve({ data: "c3RpbGw=", mimeType: "image/jpeg" });
    },
    thumbnails: {
      activeImage: () => null,
      draw: unused,
      picture: { open: unused, findText: unused },
    },
  };
  const handlers = createStyleHandlers(host);
  const call = async (
    name: string,
    args: Record<string, unknown> = {}
  ): Promise<ToolOutcome> => handlers[`backstage_${name}`](args);
  return { call, editor, shown };
};

const dataOf = (outcome: ToolOutcome): Record<string, unknown> => {
  if (outcome.isError) {
    throw new Error(`The tool failed: ${JSON.stringify(outcome.content)}`);
  }
  return outcome.structuredContent ?? {};
};

const textOf = ({ content }: ToolOutcome): string => {
  const [first] = content;
  return first?.type === "text" ? first.text : "";
};

beforeEach(() => {
  fake.reset();
  fake.dirs.add(PROJECT_DIR);
  useEditStylesStore.setState({ presets: [], loaded: true, lock: null });
  useReferenceCollectionsStore.setState({
    presets: [
      {
        id: COLLECTION,
        name: "Videos I like",
        createdAt: SAVED_AT,
        updatedAt: SAVED_AT,
        value: { references: [videoOf("a"), videoOf("b")] },
      },
    ],
    loaded: true,
    lock: null,
  });
});

// The stores live as long as the test run: leave them as a new app has them.
afterAll(() => {
  globalThis.fetch = realFetch;
  const empty = { presets: [], loaded: false, lock: null };
  useEditStylesStore.setState(empty);
  useReferenceCollectionsStore.setState(empty);
});

describe("references", () => {
  test("lists collections with the state of each video", async () => {
    const { call } = setup();
    const data = dataOf(await call("list_references"));
    expect(data.collections).toMatchObject([
      {
        collectionId: COLLECTION,
        references: [
          { referenceId: "a", status: "ready" },
          { referenceId: "b", status: "ready" },
        ],
      },
    ]);
    expect(
      (await call("list_references", { collectionId: "gone" })).isError
    ).toBe(true);
  });

  test("gives the measurement with its moments", async () => {
    const { call } = setup();
    const data = dataOf(
      await call("get_reference", {
        collectionId: COLLECTION,
        referenceId: "a",
      })
    );
    expect(data.measurement).toMatchObject({
      pace: { moments: [{ atMs: 1200, frame: "0001.jpg" }] },
    });
  });

  test("shows a still only of a video in the collection", async () => {
    const { call, shown } = setup();
    const still = { collectionId: COLLECTION, frame: "0001.jpg" };
    const outcome = await call("show_reference_still", {
      ...still,
      referenceId: "a",
    });
    expect(outcome.content[0]).toEqual({
      type: "image",
      data: "c3RpbGw=",
      mimeType: "image/jpeg",
    });
    const other = await call("show_reference_still", {
      ...still,
      referenceId: "other",
    });
    expect(other.isError).toBe(true);
    expect(shown).toEqual([["a", "0001.jpg"]]);
  });

  test("refuses network paths and files that are no video", async () => {
    const { call } = setup();
    for (const path of [
      "\\\\server\\share\\clip.mp4",
      "//server/share/clip.mp4",
      "C:/notes/keys.txt",
    ]) {
      const outcome = await call("add_reference_videos", { paths: [path] });
      expect(outcome.isError).toBe(true);
      expect(textOf(outcome)).toContain(path);
    }
    const { presets } = useReferenceCollectionsStore.getState();
    expect(presets).toHaveLength(1);
  });
});

describe("links as references", () => {
  const KNOWN = "aaaaaaaaaa1";
  const GONE = "bbbbbbbbbb2";

  // No YouTube key: only titles can be asked, and one video is gone.
  beforeEach(() => {
    useWatchConsentStore.setState({ choice: null });
    fake.commands.set("secure_storage_retrieve", () => null);
    globalThis.fetch = ((url: string) =>
      Promise.resolve(
        url.includes(KNOWN)
          ? Response.json({ title: "Launch day" })
          : new Response("", { status: 404 })
      )) as unknown as typeof fetch;
  });

  test("adds what it can and says what is wrong with the rest", async () => {
    const { call } = setup();
    const data = dataOf(
      await call("add_reference_videos", {
        collectionId: COLLECTION,
        links: [
          `https://youtu.be/${KNOWN}`,
          `https://www.youtube.com/shorts/${KNOWN}`,
          `https://youtu.be/${GONE}`,
          "https://www.youtube.com/@name",
          "https://vimeo.com/1",
          "launch video",
        ],
      })
    );
    expect(data.collectionId).toBe(COLLECTION);
    expect(data.added).toMatchObject([
      {
        title: "Launch day",
        waitsFor: expect.stringContaining("Only the user can do that."),
      },
      {
        title: "vimeo.com/1",
        waitsFor: expect.stringContaining("has to add the file"),
      },
    ]);
    const problems = (data.notAdded as string[]).join("\n");
    expect(data.notAdded).toHaveLength(3);
    expect(problems).toContain(GONE);
    expect(problems).toContain("your own YouTube key");
    expect(problems).toContain("launch video is not a web link");
  });

  test("cannot agree for the user", async () => {
    const { call } = setup();
    await call("add_reference_videos", {
      links: [`https://youtu.be/${KNOWN}`],
      consent: true,
      agreed: true,
    });
    expect(useWatchConsentStore.getState().choice).toBeNull();
    const data = dataOf(await call("list_references"));
    expect(data.collections).toMatchObject([
      {},
      {
        references: [
          {
            status: "waiting",
            link: `https://www.youtube.com/watch?v=${KNOWN}`,
          },
        ],
      },
    ]);
  });

  test("needs a file or a link", async () => {
    const { call } = setup();
    expect((await call("add_reference_videos")).isError).toBe(true);
    const outcome = await call("add_reference_videos", {
      links: ["https://www.youtube.com/@name"],
    });
    expect(outcome.isError).toBe(true);
    expect(useReferenceCollectionsStore.getState().presets).toHaveLength(1);
  });
});

describe("styles", () => {
  test("makes a style from a collection and reads it back", async () => {
    const { call } = setup();
    const made = dataOf(
      await call("make_style", { collectionId: COLLECTION, name: "Fast" })
    );
    expect(made.name).toBe("Fast");
    const read = dataOf(await call("get_style", { styleId: made.styleId }));
    expect(read.style).toEqual(made.style);
    expect(dataOf(await call("list_styles")).styles).toMatchObject([
      { styleId: made.styleId, name: "Fast", parts: { pace: "on" } },
    ]);
  });

  test("creates a style from given numbers, within the limits", async () => {
    const { call } = setup();
    const made = dataOf(
      await call("save_style", {
        name: "By hand",
        pace: { cutsPerMinute: 12, maxSilenceMs: 0 },
        layout: { aspect: "9:16", backgroundColor: "#102030" },
      })
    );
    expect(made.style).toMatchObject({
      pace: { on: true, value: { cutsPerMinute: 12, maxSilenceMs: null } },
      captions: null,
      layout: {
        on: true,
        value: {
          keepCamera: true,
          frame: {
            aspect: "9:16",
            background: { type: "color", color: "#102030" },
          },
        },
      },
      titles: null,
    });
  });

  test("a new style needs a name and a part", async () => {
    const { call } = setup();
    expect((await call("save_style", { pace: {} })).isError).toBe(true);
    expect((await call("save_style", { name: "Empty" })).isError).toBe(true);
    expect(useEditStylesStore.getState().presets).toEqual([]);
  });

  test("changes only the given fields of a style", async () => {
    const { call } = setup();
    const made = dataOf(await call("make_style", { collectionId: COLLECTION }));
    const before = made.style as Record<string, { value: object }>;
    const changed = dataOf(
      await call("save_style", {
        styleId: made.styleId,
        name: "Calm",
        pace: { cutsPerMinute: 4 },
        titles: { on: false },
      })
    );
    expect(changed.name).toBe("Calm");
    expect(changed.style).toMatchObject({
      pace: { value: { ...before.pace.value, cutsPerMinute: 4 } },
      captions: before.captions,
      titles: { on: false, value: before.titles.value },
    });
  });

  test("sets zooms and sound, which then count as changed by hand", async () => {
    const { call } = setup();
    const made = dataOf(
      await call("save_style", {
        name: "Calm",
        zooms: { easeMs: 3000 },
        sound: { loudness: -16 },
      })
    );
    expect(made.style).toMatchObject({
      zooms: { on: true, value: { scale: 1.5, easeMs: 3000 }, changed: true },
      sound: { on: true, value: { loudness: -16 }, changed: true },
    });
  });

  test("takes parts from another style", async () => {
    const { call } = setup();
    const source = dataOf(
      await call("save_style", {
        name: "Source",
        pace: { cutsPerMinute: 33 },
        sound: { loudness: -12 },
      })
    );
    const made = dataOf(
      await call("save_style", {
        name: "Mixed",
        takeFrom: source.styleId,
        takeParts: ["pace"],
        zooms: { scale: 1.3 },
      })
    );
    expect(made.style).toMatchObject({
      pace: { value: { cutsPerMinute: 33 }, changed: true },
      zooms: { value: { scale: 1.3 } },
    });
    expect(Object.keys(made.style as object)).not.toContain("sound");

    const mixed = { name: "More", takeFrom: source.styleId };
    await expect(
      call("save_style", { ...mixed, takeParts: ["titles"] })
    ).rejects.toThrow('"Source" has no titles');
    await expect(
      call("save_style", { name: "More", takeFrom: "gone" })
    ).rejects.toThrow("no style with the id");
    expect(useEditStylesStore.getState().presets).toHaveLength(2);
  });

  test("updates a style from its videos and keeps what was set", async () => {
    const { call } = setup();
    const { styleId } = dataOf(
      await call("make_style", { collectionId: COLLECTION })
    );
    await call("save_style", { styleId, pace: { cutsPerMinute: 4 } });
    useReferenceCollectionsStore.setState(({ presets }) => ({
      presets: presets.map((collection) => ({
        ...collection,
        value: {
          references: [
            videoOf("c", {
              pace: { cutsPerMinute: 30 },
              captions: { size: 0.05 },
            }),
          ],
        },
      })),
    }));
    const kept = dataOf(
      await call("save_style", { styleId, updateFromVideos: "keep" })
    );
    expect(kept.style).toMatchObject({
      pace: { value: { cutsPerMinute: 4 } },
      captions: { value: { size: 0.05 } },
    });
    const replaced = dataOf(
      await call("save_style", { styleId, updateFromVideos: "replace" })
    );
    expect(replaced.style).toMatchObject({
      pace: { value: { cutsPerMinute: 30 } },
    });
    await expect(
      call("save_style", { name: "New", updateFromVideos: "keep" })
    ).rejects.toThrow("needs a styleId");
  });

  test("finds recordings by id, or by a name only one has", () => {
    const item = (id: string, name: string): RecordingItem => ({
      id,
      name,
      projectDir: `/recordings/${id}`,
      kind: "recording",
      createdAt: 0,
      updatedAt: 0,
      durationMs: LENGTH_MS,
      width: 1920,
      height: 1080,
      posterPath: null,
      deletedAt: null,
    });
    const items = [item("1", "Demo"), item("2", "Talk"), item("3", "Talk")];
    const { found, notFound } = pickRecordings(items, [
      "demo",
      "1",
      "3",
      "Talk",
      "Other",
    ]);
    expect(found.map(({ id }) => id)).toEqual(["1", "3"]);
    expect(notFound).toEqual(["Talk", "Other"]);
  });

  test("applies a style as one undo step and returns the checks", async () => {
    const { call, editor } = setup();
    const made = dataOf(await call("make_style", { collectionId: COLLECTION }));
    const before = editor.getState().edit;
    const applied = dataOf(
      await call("apply_style", {
        styleId: made.styleId,
        parts: ["captions", "layout"],
      })
    );
    expect(applied.matching).toBe(applied.total);
    expect(editor.getState().edit.frame.aspect).toBe("9:16");
    editor.getState().undo();
    expect(editor.getState().edit).toEqual(before);
  });

  test("checking changes nothing", async () => {
    const { call, editor } = setup();
    const made = dataOf(await call("make_style", { collectionId: COLLECTION }));
    const before = editor.getState().edit;
    const checked = dataOf(
      await call("check_style", { styleId: made.styleId })
    );
    expect(checked.total).toBeGreaterThan(0);
    expect(editor.getState().edit).toBe(before);
  });

  test("says when there is no such style or project", async () => {
    const { call } = setup();
    expect((await call("apply_style", { styleId: "gone" })).isError).toBe(true);
    const made = dataOf(await call("make_style", { collectionId: COLLECTION }));
    const outcome = await call("apply_style", {
      styleId: made.styleId,
      projectId: "other",
    });
    expect(outcome.isError).toBe(true);
  });
});
