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
    openChunkFile: ({ fileName }) => {
      files[fileName] = [];
      return Promise.resolve(fileName);
    },
    appendChunk: (handle, bytes) => {
      files[handle].push(new TextDecoder().decode(bytes));
      return Promise.resolve();
    },
    closeChunkFile: (handle) => {
      closed.push(handle);
      return Promise.resolve();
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

  test("a paused track reports when it recorded", async () => {
    const clock = { now: 10_120 };
    const { deps } = makeDeps(clock);
    const tracks = startWebviewTracks(
      {
        projectDir: "C:/rec/p1",
        startedAtEpochMs: 10_000,
        camera: STREAM,
        microphone: null,
      },
      deps
    );
    await tick();
    clock.now = 15_000;
    tracks.pause();
    clock.now = 18_000;
    tracks.resume();
    clock.now = 20_000;
    expect(await tracks.stop()).toEqual([
      {
        kind: "camera",
        ok: true,
        inputName: "camera-raw.webm",
        offsetMs: 120,
        spans: [
          { startEpochMs: 10_120, endEpochMs: 15_000 },
          { startEpochMs: 18_000, endEpochMs: 20_000 },
        ],
      },
    ]);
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

  const startMicrophone = (deps: WebviewTrackDeps) =>
    startWebviewTracks(
      {
        projectDir: "x",
        startedAtEpochMs: 0,
        camera: null,
        microphone: STREAM,
      },
      deps
    );

  test("the file is opened with the offset of the track", async () => {
    const { deps } = makeDeps({ now: 120 });
    const open = deps.openChunkFile;
    const offsets: (number | undefined)[] = [];
    deps.openChunkFile = async (args) => {
      offsets.push(args.offsetMs);
      return await open(args);
    };
    const tracks = startMicrophone(deps);
    await tick();
    await tracks.stop();
    expect(offsets).toEqual([120]);
  });

  test("a recorder error keeps what was recorded before it", async () => {
    const { deps, recorders } = makeDeps({ now: 0 });
    const tracks = startMicrophone(deps);
    await tick();
    recorders.microphone.data("m1");
    recorders.microphone.emit("error", { error: new Error("device lost") });
    const [outcome] = await tracks.stop();
    expect(outcome).toEqual({
      kind: "microphone",
      ok: true,
      inputName: "microphone-raw.webm",
      offsetMs: 0,
      endedEarly: "device lost",
    });
  });

  test("an unplugged device keeps its track and says that it ended", async () => {
    const { deps, recorders, files } = makeDeps({ now: 0 });
    const tracks = startMicrophone(deps);
    await tick();
    recorders.microphone.data("m1");
    // The browser ends the recorder when its device goes away.
    recorders.microphone.stop();
    await tick();
    const [outcome] = await tracks.stop();
    expect(outcome).toEqual({
      kind: "microphone",
      ok: true,
      inputName: "microphone-raw.webm",
      offsetMs: 0,
      endedEarly: "The microphone was disconnected.",
    });
    expect(files["microphone-raw.webm"]).toEqual(["m1", "last"]);
  });

  test("a write that fails later keeps the part before it", async () => {
    const { deps, recorders, files } = makeDeps({ now: 0 });
    const append = deps.appendChunk;
    deps.appendChunk = async (handle, bytes) => {
      if (files[handle].length > 0) {
        throw new Error("The disk is full.");
      }
      await append(handle, bytes);
    };
    const tracks = startMicrophone(deps);
    await tick();
    recorders.microphone.data("m1");
    const [outcome] = await tracks.stop();
    expect(outcome).toMatchObject({
      ok: true,
      endedEarly: "The disk is full.",
    });
  });

  test("a track without any written data fails", async () => {
    const { deps } = makeDeps({ now: 0 });
    deps.appendChunk = () => Promise.reject(new Error("The disk is full."));
    const tracks = startMicrophone(deps);
    await tick();
    const [outcome] = await tracks.stop();
    expect(outcome).toEqual({
      kind: "microphone",
      ok: false,
      error: "The disk is full.",
    });
  });
});
