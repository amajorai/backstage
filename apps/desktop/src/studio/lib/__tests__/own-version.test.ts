import { describe, expect, test } from "bun:test";
import { posix } from "node:path";
import { makeProject } from "@/collab/__tests__/stores";
import {
  keepOwnVersion,
  latestOwnVersion,
  MAX_OWN_VERSIONS,
  OWN_VERSION_FILE_NAME,
  OWN_VERSION_SCHEMA_VERSION,
  type OwnVersionFiles,
} from "@/studio/lib/own-version";
import { migrateStudioProject, UnsupportedSchemaError } from "@/studio/types";

const DIR = "/rec/p1";
const PATH = `${DIR}/${OWN_VERSION_FILE_NAME}`;

const createDisk = (initial: Record<string, string> = {}) => {
  const disk = new Map(Object.entries(initial));
  const files: OwnVersionFiles = {
    join: (...parts) => Promise.resolve(posix.join(...parts)),
    exists: (path) => Promise.resolve(disk.has(path)),
    read: (path) => Promise.resolve(disk.get(path) ?? ""),
    write: (path, text) => {
      disk.set(path, text);
      return Promise.resolve();
    },
    rename: (from, to) => {
      disk.set(to, disk.get(from) ?? "");
      disk.delete(from);
      return Promise.resolve();
    },
  };
  return { disk, files };
};

const named = (name: string) => ({ ...makeProject(), name });

describe("own version of a recording, kept before a session", () => {
  test("the last one comes back whole", async () => {
    const { disk, files } = createDisk();
    expect(await latestOwnVersion(DIR, files)).toBeNull();
    await keepOwnVersion(DIR, named("First"), files);
    await keepOwnVersion(DIR, named("Second"), files);
    const latest = await latestOwnVersion(DIR, files);
    // As any project reads from disk: with what it leaves out filled in.
    expect(latest?.project).toEqual(migrateStudioProject(named("Second")));
    expect([...disk.keys()]).toEqual([PATH]);
    expect(JSON.parse(disk.get(PATH) ?? "")).toMatchObject({
      schemaVersion: OWN_VERSION_SCHEMA_VERSION,
      versions: [{ project: { name: "First" } }, {}],
    });
  });

  test("only so many are kept", async () => {
    const { disk, files } = createDisk();
    for (let index = 0; index <= MAX_OWN_VERSIONS; index++) {
      await keepOwnVersion(DIR, named(`Version ${index}`), files);
    }
    const { versions } = JSON.parse(disk.get(PATH) ?? "");
    expect(versions).toHaveLength(MAX_OWN_VERSIONS);
    expect(versions[0].project.name).toBe("Version 1");
  });

  test("a damaged file is put aside, not written over", async () => {
    const { disk, files } = createDisk({ [PATH]: "{ half" });
    await keepOwnVersion(DIR, named("New"), files);
    expect(disk.get(`${PATH}.damaged`)).toBe("{ half");
    expect((await latestOwnVersion(DIR, files))?.project.name).toBe("New");
  });

  test("a file of a newer app stays as it is", async () => {
    const text = JSON.stringify({
      schemaVersion: OWN_VERSION_SCHEMA_VERSION + 1,
      versions: [],
    });
    const { disk, files } = createDisk({ [PATH]: text });
    await expect(
      keepOwnVersion(DIR, named("New"), files)
    ).rejects.toBeInstanceOf(UnsupportedSchemaError);
    expect(disk.get(PATH)).toBe(text);
  });
});
