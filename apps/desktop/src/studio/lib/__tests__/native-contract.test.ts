import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExportFormat, ExportVideoInput } from "@/studio/lib/native";

// `native.ts` is the only place that calls the studio's Tauri commands. A
// renamed command, argument or field on either side compiles fine and fails
// only at run time, so this test holds every call of `native.ts` against the
// Rust source: command registered, argument names, struct fields, headers of
// the raw-body commands and event names.

interface Call {
  command: string;
  args: unknown;
  options: unknown;
}

const calls: Call[] = [];
const listeners: { event: string; handler: (event: unknown) => void }[] = [];
let active = true;

const realCore = await import("@tauri-apps/api/core");
const realEvent = await import("@tauri-apps/api/event");
const realInvoke = realCore.invoke;
const realListen = realEvent.listen;

mock.module("@tauri-apps/api/core", () => ({
  ...realCore,
  invoke: (command: string, args?: unknown, options?: unknown) => {
    if (!active) {
      return realInvoke(command, args as never, options as never);
    }
    calls.push({ command, args, options });
    return Promise.resolve(undefined);
  },
}));
mock.module("@tauri-apps/api/event", () => ({
  ...realEvent,
  listen: (event: string, handler: (event: unknown) => void) => {
    if (!active) {
      return realListen(event, handler as never);
    }
    listeners.push({ event, handler });
    return Promise.resolve(() => undefined);
  },
}));

const native = await import("@/studio/lib/native");

afterAll(() => {
  active = false;
});

beforeEach(() => {
  calls.length = 0;
  listeners.length = 0;
});

// ---------------------------------------------------------------------------
// Rust source
// ---------------------------------------------------------------------------

const TAURI_SRC = join(import.meta.dir, "../../../../src-tauri/src");
const STUDIO_SRC = join(TAURI_SRC, "studio");
// Every Rust file of the studio, the ones in its folders (`ffmpeg/`) too.
const ALL_FOLDERS = { recursive: true, encoding: "utf8" } as const;
const rustFiles = readdirSync(STUDIO_SRC, ALL_FOLDERS)
  .filter((name) => name.endsWith(".rs") && !name.endsWith("_tests.rs"))
  .map((name) => readFileSync(join(STUDIO_SRC, name), "utf8"));
const rust = rustFiles.join("\n");
const libRs = readFileSync(join(TAURI_SRC, "lib.rs"), "utf8");

const SNAKE_LETTER = /_([a-z])/g;
const RUST_FIELD = /^pub (\w+): (.+),$/;
const REGISTERED_COMMAND = /studio::\w+::(studio_\w+),/g;
const INVOKED_COMMAND = /invoke\(\s*"(studio_\w+)"/g;

const camel = (snake: string): string =>
  snake.replace(SNAKE_LETTER, (_, letter: string) => letter.toUpperCase());

/** Splits a parameter list at the commas outside of `<...>`. */
const splitTopLevel = (list: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of list) {
    if (char === "<") {
      depth += 1;
    } else if (char === ">") {
      depth -= 1;
    }
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
};

/** Parameters of a `#[tauri::command]` fn that come from the webview. */
const commandParams = (name: string): string[] | null => {
  const match = new RegExp(
    `#\\[tauri::command\\]\\s*pub async fn ${name}\\s*\\(([^)]*)\\)`
  ).exec(rust);
  if (!match) {
    return null;
  }
  return splitTopLevel(match[1])
    .map((part) => {
      const colon = part.indexOf(":");
      return {
        param: part.slice(0, colon).trim(),
        type: part.slice(colon + 1).trim(),
      };
    })
    .filter(
      ({ type }) =>
        !(
          type.startsWith("AppHandle") ||
          type.startsWith("State<") ||
          type.startsWith("tauri::ipc::Request") ||
          type.startsWith("Window")
        )
    )
    .map(({ param }) => camel(param));
};

interface RustField {
  name: string;
  optional: boolean;
}

/** Fields of a camelCase serde struct, as the webview spells them. */
const structFields = (name: string): RustField[] => {
  const match = new RegExp(
    `#\\[serde\\(rename_all = "camelCase"\\)\\]\\s*pub struct ${name} \\{([^}]*)\\}`
  ).exec(rust);
  if (!match) {
    throw new Error(`struct ${name} not found or not camelCase`);
  }
  const fields: RustField[] = [];
  let defaulted = false;
  for (const raw of match[1].split("\n")) {
    const line = raw.trim();
    if (line.startsWith("#[serde(default")) {
      defaulted = true;
      continue;
    }
    const field = RUST_FIELD.exec(line);
    if (field) {
      fields.push({
        name: camel(field[1]),
        optional: defaulted || field[2].startsWith("Option<"),
      });
      defaulted = false;
    }
  }
  return fields;
};

/** Keys the webview sends that Rust does not read, and required fields it misses. */
const structMismatch = (
  value: unknown,
  structName: string
): { unknown: string[]; missing: string[] } => {
  const fields = structFields(structName);
  const keys = Object.keys(value as object);
  const known = fields.map((field) => field.name);
  return {
    unknown: keys.filter((key) => !known.includes(key)),
    missing: fields
      .filter((field) => !(field.optional || keys.includes(field.name)))
      .map((field) => field.name),
  };
};

const NO_MISMATCH = { unknown: [], missing: [] };

const lastCall = (): Call => {
  const call = calls.at(-1);
  if (!call) {
    throw new Error("no invoke call");
  }
  return call;
};

/**
 * Whether the command is a registered `#[tauri::command]`, which of its
 * webview parameters were not sent and which sent keys it does not take.
 */
const commandShape = (
  call: Call
): { registered: boolean; unsent: string[]; unknown: string[] } => {
  const params = commandParams(call.command);
  const sent =
    call.args instanceof Uint8Array
      ? []
      : Object.keys((call.args as object | undefined) ?? {});
  return {
    registered: params !== null && libRs.includes(`::${call.command},`),
    unsent: (params ?? []).filter((param) => !sent.includes(param)),
    unknown: sent.filter((key) => !(params ?? []).includes(key)),
  };
};

const COMMAND_OK = { registered: true, unsent: [], unknown: [] };

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

describe("commands without arguments", () => {
  const cases: [string, () => Promise<unknown>][] = [
    ["studio_ffmpeg_status", native.ffmpegStatus],
    ["studio_ffmpeg_install", native.ffmpegInstall],
    ["studio_ffmpeg_choose_custom", native.ffmpegChooseCustom],
    ["studio_capture_capabilities", native.captureCapabilities],
    ["studio_list_displays", native.listDisplays],
    ["studio_list_windows", native.listWindows],
    [
      "studio_open_capture_permission_settings",
      native.openCapturePermissionSettings,
    ],
    ["studio_pause_recording", native.pauseRecording],
    ["studio_resume_recording", native.resumeRecording],
    ["studio_stop_recording", native.stopRecording],
    ["studio_cancel_recording", native.cancelRecording],
    ["studio_recording_status", native.recordingStatus],
    ["studio_recover_recordings", native.recoverRecordings],
  ];
  for (const [command, call] of cases) {
    test(`${command} exists in Rust and takes nothing from the webview`, async () => {
      await call();
      expect(lastCall().command).toBe(command);
      expect(commandShape(lastCall())).toEqual(COMMAND_OK);
    });
  }
});

describe("commands with arguments", () => {
  test("startRecording wraps the options and matches StartRecordingOptions", async () => {
    await native.startRecording({
      target: { kind: "display", displayId: "d1" },
      fps: 60,
      projectName: "Demo",
      bakeCursor: true,
    });
    const call = lastCall();
    expect(call.command).toBe("studio_start_recording");
    expect(commandShape(call)).toEqual(COMMAND_OK);
    expect(
      structMismatch(
        (call.args as { options: unknown }).options,
        "StartRecordingOptions"
      )
    ).toEqual(NO_MISMATCH);
  });

  test("capture targets use the tags and field names Rust expects", () => {
    expect(rust).toContain('#[serde(tag = "kind", rename_all = "lowercase")]');
    for (const field of ["displayId", "windowId"]) {
      expect(rust).toContain(`#[serde(rename = "${field}")]`);
    }
    for (const variant of ["Display {", "Region {", "Window {"]) {
      expect(rust).toContain(variant);
    }
  });

  test("probeMedia sends `path`", async () => {
    await native.probeMedia("/v.mp4");
    expect(lastCall().args).toEqual({ path: "/v.mp4" });
    expect(commandShape(lastCall())).toEqual(COMMAND_OK);
  });

  test("finalizeWebviewTrack matches FinalizeTrackArgs", async () => {
    await native.finalizeWebviewTrack({
      projectDir: "/rec/p1",
      kind: "camera",
      inputName: "camera.webm",
      offsetMs: 120,
    });
    expect(commandShape(lastCall())).toEqual(COMMAND_OK);
    expect(
      structMismatch(
        (lastCall().args as { args: unknown }).args,
        "FinalizeTrackArgs"
      )
    ).toEqual(NO_MISMATCH);
  });

  test("importVideo matches ImportVideoArgs", async () => {
    await native.importVideo({ sourcePath: "/v.mov", projectName: "Clip" });
    expect(commandShape(lastCall())).toEqual(COMMAND_OK);
    expect(
      structMismatch(
        (lastCall().args as { args: unknown }).args,
        "ImportVideoArgs"
      )
    ).toEqual(NO_MISMATCH);
  });

  test("importStills matches ImportStillsArgs and every frame StillFrame", async () => {
    await native.importStills({
      frames: [{ path: "/w/page-001.jpg", durationMs: 5000 }],
      projectName: "Launch",
    });
    const call = lastCall();
    expect(call.command).toBe("studio_import_stills");
    expect(commandShape(call)).toEqual(COMMAND_OK);
    const args = (call.args as { args: { frames: unknown[] } }).args;
    expect(structMismatch(args, "ImportStillsArgs")).toEqual(NO_MISMATCH);
    expect(structMismatch(args.frames[0], "StillFrame")).toEqual(NO_MISMATCH);
  });

  test("audioPeaks matches AudioPeaksArgs", async () => {
    await native.audioPeaks({ path: "/rec/p1/mic.m4a", buckets: 400 });
    expect(commandShape(lastCall())).toEqual(COMMAND_OK);
    expect(
      structMismatch(
        (lastCall().args as { args: unknown }).args,
        "AudioPeaksArgs"
      )
    ).toEqual(NO_MISMATCH);
  });

  test("exportStart matches ExportOptions and every audio piece AudioEditSegment", async () => {
    await native.exportStart({
      outputPath: "/out/demo.mp4",
      format: "mp4",
      width: 1920,
      height: 1080,
      fps: 60,
      durationMs: 10_000,
      videoInput: "h264",
      videoBitrate: 12_000_000,
      audio: [
        {
          path: "/rec/p1/mic.m4a",
          mediaStartMs: 0,
          mediaEndMs: 5000,
          outputStartMs: 0,
          speed: 1,
          gain: 1,
          fadeInMs: 250,
          fadeOutMs: 500,
        },
      ],
    });
    expect(commandShape(lastCall())).toEqual(COMMAND_OK);
    const { options } = lastCall().args as {
      options: { audio: unknown[] };
    };
    expect(structMismatch(options, "ExportOptions")).toEqual(NO_MISMATCH);
    expect(structMismatch(options.audio[0], "AudioEditSegment")).toEqual(
      NO_MISMATCH
    );
  });

  test("export formats and video inputs are the lowercase Rust variants", () => {
    const formats: ExportFormat[] = ["mp4", "webm", "gif"];
    const inputs: ExportVideoInput[] = ["h264", "mjpeg"];
    const variants = (name: string): string[] => {
      const match = new RegExp(
        `#\\[serde\\(rename_all = "lowercase"\\)\\]\\s*pub enum ${name} \\{([^}]*)\\}`
      ).exec(rust);
      return (match?.[1] ?? "")
        .split(",")
        .map((part) => part.trim().toLowerCase())
        .filter(Boolean)
        .sort();
    };
    expect(variants("ExportFormat")).toEqual([...formats].sort());
    expect(variants("ExportVideoInput")).toEqual([...inputs].sort());
  });

  test("exportFinish and exportCancel send `jobId`", async () => {
    await native.exportFinish("job-1");
    expect(lastCall().args).toEqual({ jobId: "job-1" });
    expect(commandShape(lastCall())).toEqual(COMMAND_OK);
    await native.exportCancel("job-1");
    expect(lastCall()).toMatchObject({
      command: "studio_export_cancel",
      args: { jobId: "job-1" },
    });
    expect(commandShape(lastCall())).toEqual(COMMAND_OK);
  });

  test("openChunkFile matches ChunkOpenArgs, closeChunkFile sends `handleId`", async () => {
    await native.openChunkFile({
      projectDir: "/rec/p1",
      fileName: "mic.webm",
      offsetMs: 120,
    });
    expect(commandShape(lastCall())).toEqual(COMMAND_OK);
    expect(
      structMismatch(
        (lastCall().args as { args: unknown }).args,
        "ChunkOpenArgs"
      )
    ).toEqual(NO_MISMATCH);
    await native.closeChunkFile("h1");
    expect(lastCall().args).toEqual({ handleId: "h1" });
    expect(commandShape(lastCall())).toEqual(COMMAND_OK);
  });
});

describe("raw body commands", () => {
  test("exportWrite sends the bytes as the body and the job in x-job-id", async () => {
    const bytes = new Uint8Array([0, 0, 0, 1, 0x67]);
    await native.exportWrite("job-7", bytes);
    const call = lastCall();
    expect(call.command).toBe("studio_export_write");
    expect(call.args).toBe(bytes);
    expect(call.options).toEqual({ headers: { "x-job-id": "job-7" } });
    expect(commandShape(call)).toEqual(COMMAND_OK);
    expect(rust).toContain('header_value(&request, "x-job-id")');
  });

  test("appendChunk sends the bytes as the body and the handle in x-handle-id", async () => {
    const bytes = new Uint8Array([26, 69, 223, 163]);
    await native.appendChunk("h-3", bytes);
    const call = lastCall();
    expect(call.command).toBe("studio_chunk_append");
    expect(call.args).toBe(bytes);
    expect(call.options).toEqual({ headers: { "x-handle-id": "h-3" } });
    expect(commandShape(call)).toEqual(COMMAND_OK);
    expect(rust).toContain('header_value(&request, "x-handle-id")');
  });
});

describe("events", () => {
  test("event names are the ones Rust emits", () => {
    expect(rust).toContain(
      `FFMPEG_PROGRESS_EVENT: &str = "${native.FFMPEG_PROGRESS_EVENT}"`
    );
    expect(rust).toContain(
      `RECORDING_STATUS_EVENT: &str = "${native.RECORDING_STATUS_EVENT}"`
    );
    expect(rust).toContain(
      `EXPORT_PROGRESS_EVENT: &str = "${native.EXPORT_PROGRESS_EVENT}"`
    );
    expect(rust).toContain(
      `RECORDER_HOTKEY_EVENT: &str = "${native.RECORDER_HOTKEY_EVENT}"`
    );
    expect(rust).toContain(
      `SYSTEM_AUDIO_LOST_EVENT: &str = "${native.SYSTEM_AUDIO_LOST_EVENT}"`
    );
  });

  test("listeners subscribe to their event and hand over only the payload", async () => {
    const received: unknown[] = [];
    await native.onFfmpegProgress((progress) => received.push(progress));
    await native.onRecordingStatus((status) => received.push(status));
    await native.onExportProgress((progress) => received.push(progress));
    expect(listeners.map((listener) => listener.event)).toEqual([
      native.FFMPEG_PROGRESS_EVENT,
      native.RECORDING_STATUS_EVENT,
      native.EXPORT_PROGRESS_EVENT,
    ]);
    for (const [index, listener] of listeners.entries()) {
      listener.handler({
        event: listener.event,
        id: index,
        payload: { index },
      });
    }
    expect(received).toEqual([{ index: 0 }, { index: 1 }, { index: 2 }]);
  });
});

// The capture toolbar, overlay and screenshot commands are declared in
// `capture-native.ts` instead (see `capture-native-contract.test.ts`), the
// ones that read a reference video in `native-reference.ts`.
test("every studio command registered in lib.rs is called by one of the native files", () => {
  const registered = [...libRs.matchAll(REGISTERED_COMMAND)].map(
    (match) => match[1]
  );
  const nativeSource = [
    "../native.ts",
    "../capture-native.ts",
    "../native-reference.ts",
  ]
    .map((file) => readFileSync(join(import.meta.dir, file), "utf8"))
    .join("\n");
  const used = [...nativeSource.matchAll(INVOKED_COMMAND)].map(
    (match) => match[1]
  );
  expect(registered.length).toBeGreaterThan(20);
  expect([...new Set(registered)].sort()).toEqual([...new Set(used)].sort());
});
