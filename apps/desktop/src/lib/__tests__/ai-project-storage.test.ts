import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import type { AiGenerationNode } from "@/lib/ai-project-storage";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

const fake = await installFakeTauri();
const storage = await import("@/lib/ai-project-storage");
const { closeDb } = await import("@/lib/db");

const BASE = `${APP_DATA_DIR}/ai-projects`;

afterEach(async () => {
  await closeDb();
  fake.reset();
  setSystemTime();
});

const node = (
  id: string,
  parentId: string | null,
  extra: Partial<AiGenerationNode> = {}
): AiGenerationNode => ({
  id,
  parentId,
  position: { x: 0, y: 0 },
  prompt: `prompt ${id}`,
  autoPrompt: "",
  model: "model",
  imageCount: 1,
  timestamp: 1,
  ...extra,
});

describe("project records", () => {
  test("create, rename, list newest first, delete with its folder", async () => {
    setSystemTime(new Date(1000));
    await storage.createAiProject("a", "First");
    setSystemTime(new Date(2000));
    await storage.createAiProject("b", "Second");

    expect(JSON.parse(fake.readText(`${BASE}/a/graph.json`))).toEqual({
      schemaVersion: 1,
      nodes: [],
      activeNodeId: null,
    });
    expect((await storage.listAiProjects()).map((p) => p.id)).toEqual([
      "b",
      "a",
    ]);

    setSystemTime(new Date(3000));
    await storage.renameAiProject("a", "Renamed");
    expect(await storage.listAiProjects()).toEqual([
      { id: "a", name: "Renamed", createdAt: 1000, updatedAt: 3000 },
      { id: "b", name: "Second", createdAt: 2000, updatedAt: 2000 },
    ]);

    await storage.deleteAiProject("a");
    expect((await storage.listAiProjects()).map((p) => p.id)).toEqual(["b"]);
    expect(fake.dirs.has(`${BASE}/a`)).toBe(false);
    expect(fake.dirs.has(`${BASE}/b`)).toBe(true);
  });

  test("a duplicate id is refused and leaves the first project alone", async () => {
    await storage.createAiProject("a", "First");
    await expect(storage.createAiProject("a", "Again")).rejects.toThrow();
    expect((await storage.listAiProjects())[0]?.name).toBe("First");
  });

  test("deleting a project whose folder is already gone still drops the record", async () => {
    await storage.createAiProject("a", "First");
    fake.files.delete(`${BASE}/a/graph.json`);
    fake.dirs.delete(`${BASE}/a`);
    await storage.deleteAiProject("a");
    expect(await storage.listAiProjects()).toEqual([]);
  });
});

describe("project graph", () => {
  test("save then load round-trips the graph and touches updatedAt", async () => {
    setSystemTime(new Date(1000));
    await storage.createAiProject("a", "First");
    setSystemTime(new Date(5000));
    const graph = {
      schemaVersion: 1,
      nodes: [node("n1", null), node("n2", "n1")],
      activeNodeId: "n2",
    };
    await storage.saveProjectGraph("a", graph);
    expect(await storage.loadProjectGraph("a")).toEqual(graph);
    expect((await storage.listAiProjects())[0]?.updatedAt).toBe(5000);
  });

  test("save stamps the current schema version whatever the caller passed", async () => {
    await storage.createAiProject("a", "First");
    await storage.saveProjectGraph("a", {
      schemaVersion: 0,
      nodes: [],
      activeNodeId: null,
    });
    expect(
      JSON.parse(fake.readText(`${BASE}/a/graph.json`)).schemaVersion
    ).toBe(1);
  });

  test("a graph file without schemaVersion migrates and keeps every field", async () => {
    fake.writeText(
      `${BASE}/old/graph.json`,
      JSON.stringify({ nodes: [node("n1", null)], activeNodeId: "n1" })
    );
    expect(await storage.loadProjectGraph("old")).toEqual({
      schemaVersion: 1,
      nodes: [node("n1", null)],
      activeNodeId: "n1",
    });
  });

  test("a project without a graph file loads an empty graph", async () => {
    expect(await storage.loadProjectGraph("missing")).toEqual({
      schemaVersion: 1,
      nodes: [],
      activeNodeId: null,
    });
  });
});

describe("node images", () => {
  test("saved images load back in index order and missing indexes are skipped", async () => {
    const png = (byte: number) =>
      `data:image/webp;base64,${btoa(String.fromCharCode(byte, byte))}`;
    await storage.saveNodeImage("a", "n1", 0, png(1));
    await storage.saveNodeImage("a", "n1", 2, png(3));
    await storage.saveNodeImage("a", "n2", 1, png(9));

    expect([...(fake.files.get(`${BASE}/a/n1_0.webp`) ?? [])]).toEqual([1, 1]);
    expect(await storage.loadNodeImages("a", "n1", 3)).toEqual([
      png(1),
      png(3),
    ]);
    expect(await storage.loadNodeImages("a", "n1", 0)).toEqual([]);
  });

  test("a data URL without content is refused before anything is written", async () => {
    await expect(
      storage.saveNodeImage("a", "n1", 0, "data:image/webp;base64,")
    ).rejects.toThrow("Invalid data URL");
    expect(fake.files.size).toBe(0);
  });
});

describe("computeTreeLayout", () => {
  const W = 240 + 40;
  const H = 220 + 60;

  test("an empty graph has no positions", () => {
    expect(storage.computeTreeLayout([]).size).toBe(0);
  });

  test("leaves sit side by side and each parent centres over its children", () => {
    const layout = storage.computeTreeLayout([
      node("root", null),
      node("a", "root"),
      node("b", "root"),
      node("a1", "a"),
      node("a2", "a"),
      node("a3", "a"),
    ]);
    expect(Object.fromEntries(layout)).toEqual({
      a1: { x: 0, y: 2 * H },
      a2: { x: W, y: 2 * H },
      a3: { x: 2 * W, y: 2 * H },
      a: { x: W, y: H },
      b: { x: 3 * W, y: H },
      root: { x: 1.5 * W, y: 0 },
    });
  });

  test("several roots are laid out one after another without overlap", () => {
    const layout = storage.computeTreeLayout([
      node("r1", null),
      node("r2", null),
      node("c", "r2"),
    ]);
    expect(layout.get("r1")).toEqual({ x: 0, y: 0 });
    expect(layout.get("c")).toEqual({ x: W, y: H });
    expect(layout.get("r2")).toEqual({ x: W, y: 0 });
  });

  test("a node whose parent is missing gets no position", () => {
    const layout = storage.computeTreeLayout([
      node("r", null),
      node("orphan", "deleted"),
    ]);
    expect([...layout.keys()]).toEqual(["r"]);
  });
});
