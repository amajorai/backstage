import { beforeEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const images = await import("@/studio/lib/background-image");
const { createDefaultEdit } = await import("@/studio/types");

type RecordingProject = import("@/studio/types").RecordingProject;

const PROJECT_DIR = "/app-data/recordings/p1";
const PICTURE = "/home/me/Pictures/Beach day.JPG";
const BYTES = new Uint8Array([255, 216, 255, 1, 2, 3]);
const COPY_NAME = /^background-[0-9a-f]{12}-Beach-day\.jpg$/;

const project = (background: string | null): RecordingProject => {
  const edit = createDefaultEdit(10_000);
  return {
    schemaVersion: 2,
    id: "p1",
    name: "p1",
    createdAt: "2026-12-10T00:00:00Z",
    updatedAt: "2026-12-10T00:00:00Z",
    kind: "recording",
    sources: {
      display: {
        path: "display.mp4",
        width: 1920,
        height: 1080,
        fps: 30,
        durationMs: 10_000,
        offsetMs: 0,
      },
    },
    edit: {
      ...edit,
      frame: {
        ...edit.frame,
        background:
          background === null
            ? { type: "none" }
            : { type: "image", path: background, blur: 4 },
      },
    },
    transcripts: [],
  };
};

const backgroundPath = (p: RecordingProject): string | null =>
  p.edit.frame.background.type === "image"
    ? p.edit.frame.background.path
    : null;

// What Rust's `studio_adopt_background_image` does: an existing copy is
// kept, a missing source fails, anything else is copied in.
const adoptInRust = (args: Record<string, unknown>): null => {
  const { projectDir, sourcePath, name } = args.args as {
    projectDir: string;
    sourcePath: string;
    name: string;
  };
  const target = `${projectDir}/${name}`;
  if (fake.files.has(target)) {
    return null;
  }
  const bytes = fake.files.get(sourcePath);
  if (!bytes) {
    throw new Error("The background image is no longer there.");
  }
  fake.files.set(target, bytes);
  return null;
};

beforeEach(() => {
  fake.reset();
  fake.dirs.add("/app-data/recordings");
  fake.dirs.add(PROJECT_DIR);
  fake.dirs.add("/home/me/Pictures");
  fake.files.set(PICTURE, BYTES);
  fake.commands.set("studio_adopt_background_image", adoptInRust);
});

describe("background images", () => {
  test("one source always gets the same name, keeping its own", async () => {
    const name = await images.backgroundImageName(PICTURE);
    expect(name).toMatch(COPY_NAME);
    expect(await images.backgroundImageName(PICTURE)).toBe(name);
    const other = await images.backgroundImageName("/other/Beach day.JPG");
    expect(other).not.toBe(name);
  });

  test("a picked image is copied into the project folder", async () => {
    const name = await images.copyBackgroundImage(PROJECT_DIR, PICTURE);
    expect(fake.files.get(`${PROJECT_DIR}/${name}`)).toEqual(BYTES);
  });

  test("picking the same image again takes its current content", async () => {
    const name = await images.copyBackgroundImage(PROJECT_DIR, PICTURE);
    const edited = new Uint8Array([9, 9, 9]);
    fake.files.set(PICTURE, edited);
    await images.copyBackgroundImage(PROJECT_DIR, PICTURE);
    expect(fake.files.get(`${PROJECT_DIR}/${name}`)).toEqual(edited);
  });

  test("an outside image of an old project moves in on open", async () => {
    const old = project(PICTURE);
    const adopted = await images.adoptBackgroundImage(PROJECT_DIR, old);
    const name = backgroundPath(adopted);
    expect(name).toStartWith(images.BACKGROUND_IMAGE_PREFIX);
    expect(fake.files.get(`${PROJECT_DIR}/${name}`)).toEqual(BYTES);
    expect(adopted.edit.frame.background).toMatchObject({ blur: 4 });
  });

  test("an earlier copy is used when the outside image is gone", async () => {
    const old = project(PICTURE);
    const first = await images.adoptBackgroundImage(PROJECT_DIR, old);
    fake.files.delete(PICTURE);
    const again = await images.adoptBackgroundImage(PROJECT_DIR, old);
    expect(backgroundPath(again)).toBe(backgroundPath(first));
  });

  test("a project that cannot be adopted comes back unchanged", async () => {
    fake.files.delete(PICTURE);
    const missing = project(PICTURE);
    const result = await images.adoptBackgroundImage(PROJECT_DIR, missing);
    expect(result).toBe(missing);
    for (const untouched of [
      project(null),
      project("background-abc.png"),
      project(`${PROJECT_DIR}/desk.png`),
    ]) {
      const same = await images.adoptBackgroundImage(PROJECT_DIR, untouched);
      expect(same).toBe(untouched);
    }
  });
});
