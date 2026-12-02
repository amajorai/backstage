import { describe, expect, test } from "bun:test";
import {
  startWebviewTracks,
  type WebviewTrackDeps,
} from "@/studio/recorder/use-webview-tracks";

type Listener = (event: Event & { data?: Blob }) => void;

/** Enough of MediaRecorder for the track code: events, state, timeslice. */
class FakeRecorder {
  state: "inactive" | "recording" | "paused" = "inactive";
  timeslice = 0;
  readonly options: MediaRecorderOptions;
  private readonly listeners = new Map<string, Listener[]>();

  constructor(options: MediaRecorderOptions) {
    this.options = options;
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  emit(type: string, extra: Record<string, unknown> = {}): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(Object.assign(new Event(type), extra));
    }
  }

  start(timeslice: number): void {
    this.timeslice = timeslice;
    this.state = "recording";
    queueMicrotask(() => this.emit("start"));
  }

  pause(): void {
    this.state = "paused";
  }

  resume(): void {
    this.state = "recording";
  }

  data(text: string): void {
    this.emit("dataavailable", { data: new Blob([text]) });
  }

  stop(): void {
    this.state = "inactive";
    queueMicrotask(() => {
      this.data("last");
      this.emit("stop");
    });
  }
}

const makeDeps = (clock: { now: number }) => {
  const recorders: Record<string, FakeRecorder> = {};
  const files: Record<string, string[]> = {};
  const closed: string[] = [];
  const deps: WebviewTrackDeps = {
    openChunkFile: async ({ fileName }) => {
      files[fileName] = [];
      return fileName;
    },
    appendChunk: async (handle, bytes) => {
      files[handle].push(new TextDecoder().decode(bytes));
    },
    closeChunkFile: async (handle) => {
      closed.push(handle);
    },
    createRecorder: (kind, _stream, options) => {
      const recorder = new FakeRecorder(options);
      recorders[kind] = recorder;
      return recorder as unknown as MediaRecorder;
    },
    isTypeSupported: (type) => type.includes("webm"),
    now: () => clock.now,
  };
  return { deps, recorders, files, closed };
};

const STREAM = {} as MediaStream;
const tick = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("webview tracks", () => {
  test("records each device to its own file with its offset", async () => {
    const clock = { now: 10_120 };
    const { deps, recorders, files, closed } = makeDeps(clock);
    const tracks = startWebviewTracks(
      {
        projectDir: "C:/rec/p1",
        startedAtEpochMs: 10_000,
        camera: STREAM,
        microphone: STREAM,
      },
      deps
    );
    await tick();
    expect(recorders.camera.timeslice).toBe(1000);
    expect(recorders.camera.options.mimeType).toBe("video/webm;codecs=vp9");
    expect(recorders.microphone.options.mimeType).toBe(
      "audio/webm;codecs=opus"
    );
    recorders.camera.data("c1");
    recorders.microphone.data("m1");
    recorders.camera.data("c2");

    tracks.pause();
    expect(recorders.camera.state).toBe("paused");
    tracks.resume();
    expect(recorders.camera.state).toBe("recording");

    const outcomes = await tracks.stop();
    expect(outcomes).toEqual([
      { kind: "camera", ok: true, inputName: "camera-raw.webm", offsetMs: 120 },
      {
        kind: "microphone",
        ok: true,
        inputName: "microphone-raw.webm",
        offsetMs: 120,
      },
    ]);
    expect(files["camera-raw.webm"]).toEqual(["c1", "c2", "last"]);
    expect(files["microphone-raw.webm"]).toEqual(["m1", "last"]);
    expect(closed.sort()).toEqual(["camera-raw.webm", "microphone-raw.webm"]);
  });

  test("no streams means no recorders", async () => {
    const { deps, recorders } = makeDeps({ now: 0 });
    const tracks = startWebviewTracks(
      { projectDir: "x", startedAtEpochMs: 0, camera: null, microphone: null },
      deps
    );
    expect(tracks.kinds).toEqual([]);
    expect(await tracks.stop()).toEqual([]);
    expect(Object.keys(recorders)).toEqual([]);
  });

  test("a device that cannot record is reported, the other one goes on", async () => {
    const clock = { now: 5 };
    const { deps } = makeDeps(clock);
    const create = deps.createRecorder;
    deps.createRecorder = (kind, stream, options) => {
      if (kind === "camera") {
        throw new Error("The camera stream has no video.");
      }
      return create(kind, stream, options);
    };
    const tracks = startWebviewTracks(
      {
        projectDir: "x",
        startedAtEpochMs: 0,
        camera: STREAM,
        microphone: STREAM,
      },
      deps
    );
    await tick();
    const outcomes = await tracks.stop();
    expect(outcomes).toContainEqual({
      kind: "camera",
      ok: false,
      error: "The camera stream has no video.",
    });
    expect(outcomes.find((o) => o.kind === "microphone")?.ok).toBe(true);
  });

  test("a recorder error makes the track fail", async () => {
    const { deps, recorders } = makeDeps({ now: 0 });
    const tracks = startWebviewTracks(
      {
        projectDir: "x",
        startedAtEpochMs: 0,
        camera: null,
        microphone: STREAM,
      },
      deps
    );
    await tick();
    recorders.microphone.emit("error", { error: new Error("device lost") });
    const [outcome] = await tracks.stop();
    expect(outcome).toEqual({
      kind: "microphone",
      ok: false,
      error: "device lost",
    });
  });
});
