import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { makeProject } from "@/collab/__tests__/stores";
import { BUILT_IN_TITLES } from "@/studio/presets/built-in-titles";
import {
  createVideoEditorStore,
  VideoEditorProvider,
  type VideoEditorStore,
} from "@/studio/stores/video-editor-store";
import { installFakeBrowser } from "@/test-support/fake-browser";

// The timeline's imports read the OS colour scheme while they load, so the
// browser fakes go in before it is imported.
installFakeBrowser();
const { Timeline } = await import("@/studio/components/Timeline");

// The timeline as the editor draws it, rendered to markup: adding a title
// gives it a lane with a block, and the lane switches show their state.

/** A recording with a microphone, so it has a sound lane. */
const makeStore = (): VideoEditorStore => {
  const project = makeProject();
  project.sources.microphone = {
    path: "mic.m4a",
    durationMs: project.sources.display.durationMs,
    offsetMs: 0,
  };
  return createVideoEditorStore({
    projectDir: "/rec/p1",
    project,
    cursorTrack: null,
    media: {
      display: "asset://display.mp4",
      camera: null,
      microphone: "asset://mic.m4a",
      systemAudio: null,
    },
    saveFn: (_dir, saved) => Promise.resolve(saved),
    autosaveDelayMs: 3_600_000,
  });
};

/** Server rendering reads a zustand store's initial state; hand it the current one. */
const render = (store: VideoEditorStore): string =>
  renderToStaticMarkup(
    <VideoEditorProvider
      store={{ ...store, getInitialState: () => store.getState() }}
    >
      <Timeline />
    </VideoEditorProvider>
  );

const lowerThird = () => {
  const found = BUILT_IN_TITLES.find((title) => title.id === "lower-third");
  if (!found) {
    throw new Error("no lower third");
  }
  return found.look;
};

/** The `aria-pressed` of the lane switch with this name, or null. */
const pressed = (markup: string, name: string): string | null =>
  new RegExp(`aria-label="${name}" aria-pressed="(true|false)"`).exec(
    markup
  )?.[1] ?? null;

describe("timeline lanes in the editor", () => {
  test("a recording shows its video, zoom and audio lanes, no title lane", () => {
    const markup = render(makeStore());
    expect(markup).toContain('aria-label="Timeline lanes"');
    expect(pressed(markup, "Hide Video")).toBe("false");
    expect(pressed(markup, "Lock Video")).toBe("false");
    expect(pressed(markup, "Hide Zoom")).toBe("false");
    expect(pressed(markup, "Mute Audio")).toBe("false");
    expect(pressed(markup, "Lock Audio")).toBe("false");
    expect(pressed(markup, "Hide Titles")).toBeNull();
  });

  test("adding a title gives it a lane with its block, above the video", () => {
    const store = makeStore();
    store.getState().addTitle(lowerThird());
    const markup = render(store);
    expect(pressed(markup, "Hide Titles")).toBe("false");
    expect(pressed(markup, "Lock Titles")).toBe("false");
    expect(markup).toContain('aria-label="Title &quot;Alex Morgan&quot;');
    expect(markup.indexOf('data-lane="overlay"')).toBeLessThan(
      markup.indexOf('data-lane="video"')
    );
  });

  test("the lane switches show what they are set to", () => {
    const store = makeStore();
    store.getState().addTitle(lowerThird());
    const track = store.getState().edit.tracks?.[0];
    if (!track) {
      throw new Error("no title track");
    }
    store.getState().setLaneFlags(track.id, { hidden: true }, "Hide Titles");
    store.getState().setLaneFlags("main", { muted: true }, "Mute Audio");
    store.getState().setLaneFlags("main", { locked: true }, "Lock Video");
    const markup = render(store);
    expect(pressed(markup, "Hide Titles")).toBe("true");
    expect(pressed(markup, "Mute Audio")).toBe("true");
    expect(pressed(markup, "Lock Video")).toBe("true");
    expect(pressed(markup, "Hide Video")).toBe("false");
    // The hidden title lane and the muted sound lane are drawn faded.
    expect(markup.match(/class="opacity-40"/g)).toHaveLength(2);
    // Each switch is one undo step.
    expect(store.getState().undoLabel).toBe("Lock Video");
    store.getState().undo();
    expect(pressed(render(store), "Lock Video")).toBe("false");
  });
});
