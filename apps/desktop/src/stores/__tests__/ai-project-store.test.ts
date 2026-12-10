import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

const fake = await installFakeTauri();
const { SessionDeletedError, useAiProjectStore } = await import(
  "@/stores/use-ai-project-store"
);
const { closeDb } = await import("@/lib/db");
const { loadNodeImages, loadProjectGraph } = await import(
  "@/lib/ai-project-storage"
);

const initial = useAiProjectStore.getState();
// A PNG signature, so the type read back from the bytes is image/png.
const image = (byte: number) =>
  `data:image/png;base64,${btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, byte))}`;

afterEach(async () => {
  useAiProjectStore.setState(initial, true);
  await closeDb();
  fake.reset();
  setSystemTime();
});

const store = () => useAiProjectStore.getState();

describe("useAiProjectStore", () => {
  test("load lists saved projects and marks the list loaded", async () => {
    expect(store().isLoaded).toBe(false);
    await store().createProject("One");
    useAiProjectStore.setState({ projects: [], isLoaded: false });
    await store().load();
    expect(store().isLoaded).toBe(true);
    expect(store().projects.map((p) => p.name)).toEqual(["One"]);
  });

  test("a failed load keeps the error, and a retry clears it while it runs", async () => {
    await store().createProject("One");
    useAiProjectStore.setState({ projects: [], isLoaded: false });
    fake.sqlFault = (query) => {
      if (query.includes("SELECT * FROM ai_projects")) {
        throw new Error("disk I/O error");
      }
    };
    await store().load();
    expect(store().isLoaded).toBe(false);
    expect(store().loadError).toBeTruthy();

    fake.sqlFault = null;
    const retry = store().load();
    expect(store().loadError).toBeNull();
    await retry;
    expect(store().isLoaded).toBe(true);
    expect(store().projects.map((p) => p.name)).toEqual(["One"]);
  });

  test("createProject uses a default name and returns the new id", async () => {
    const id = await store().createProject();
    expect(store().projects).toEqual([
      expect.objectContaining({ id, name: "Untitled AI Session" }),
    ]);
  });

  test("addGeneration refuses a session that was deleted", async () => {
    await expect(
      store().addGeneration({
        projectId: "gone",
        images: [image(1)],
        prompt: "p",
        autoPrompt: "",
        model: "m",
        parentNodeId: null,
      })
    ).rejects.toBeInstanceOf(SessionDeletedError);
    expect(fake.files.size).toBe(0);
  });

  test("a session deleted while its images are saved leaves no files behind", async () => {
    const id = await store().createProject("P");
    const adding = store().addGeneration({
      projectId: id,
      images: [image(1)],
      prompt: "p",
      autoPrompt: "",
      model: "m",
      parentNodeId: null,
    });
    const removing = store().removeProject(id);
    await Promise.allSettled([adding, removing]);
    await removing;
    expect(store().projects).toEqual([]);
    const left = [...fake.files.keys()].filter((p) =>
      p.includes(`/ai-projects/${id}`)
    );
    expect(left).toEqual([]);
  });

  test("openProject waits for a generation that is being saved", async () => {
    const id = await store().createProject("P");
    const adding = store().addGeneration({
      projectId: id,
      images: [image(1)],
      prompt: "p",
      autoPrompt: "",
      model: "m",
      parentNodeId: null,
    });
    await store().openProject(id);
    const node = await adding;
    expect(store().openGraph?.nodes.map((n) => n.id)).toEqual([node]);
  });

  test("a rename typed while the first images are saved is kept", async () => {
    const id = await store().createProject();
    // The user renames the session after it was read for its name, while
    // the tree is written.
    fake.fsFault = (operation, path) => {
      if (operation === "writeFile" && path.endsWith("graph.json")) {
        fake
          .sqlite("sqlite:gallery.db")
          .query("UPDATE ai_projects SET name = ? WHERE id = ?")
          .run("My launch", id);
      }
    };
    await store().addGeneration({
      projectId: id,
      images: [image(1)],
      prompt: "a robot",
      autoPrompt: "",
      model: "m",
      parentNodeId: null,
    });
    fake.fsFault = null;
    expect(store().projects[0]?.name).toBe("My launch");
  });

  test("addGeneration saves images and a laid out graph, and selects the new node", async () => {
    setSystemTime(new Date(1234));
    const id = await store().createProject("P");
    await store().openProject(id);

    const root = await store().addGeneration({
      projectId: id,
      images: [image(1), image(2)],
      prompt: "a cat",
      autoPrompt: "auto",
      model: "m",
      parentNodeId: null,
    });
    const child = await store().addGeneration({
      projectId: id,
      images: [image(3)],
      prompt: "a dog",
      autoPrompt: "",
      model: "m",
      parentNodeId: root,
      parentImageIndex: 1,
    });

    const graph = store().openGraph;
    expect(graph?.activeNodeId).toBe(child);
    expect(graph?.nodes.map((n) => [n.id, n.parentId, n.imageCount])).toEqual([
      [root, null, 2],
      [child, root, 1],
    ]);
    expect(graph?.nodes[0]?.timestamp).toBe(1234);
    // The child sits one row below the root.
    expect(graph?.nodes[1]?.position.y).toBeGreaterThan(
      graph?.nodes[0]?.position.y ?? 0
    );
    expect(await loadProjectGraph(id)).toEqual(graph as never);
    expect(graph?.nodes[1]?.parentImageIndex).toBe(1);
    expect(graph?.nodes[0]?.parentImageIndex).toBeUndefined();
    expect(await loadNodeImages(id, root, 2)).toEqual([image(1), image(2)]);
  });

  test("a session on the default name is named after its first prompt", async () => {
    const id = await store().createProject();
    const add = (prompt: string) =>
      store().addGeneration({
        projectId: id,
        images: [image(1)],
        prompt,
        autoPrompt: "",
        model: "m",
        parentNodeId: null,
      });
    await add("  a bold thumbnail of a robot cooking pancakes ");
    expect(store().projects[0]?.name).toBe(
      "A bold thumbnail of a robot cooking pancakes"
    );
    // Named once: later prompts keep it.
    await add("something else");
    expect(store().projects[0]?.name).toBe(
      "A bold thumbnail of a robot cooking pancakes"
    );
  });

  test("a session the user named keeps its name", async () => {
    const id = await store().createProject();
    await store().renameProject(id, "My launch");
    await store().addGeneration({
      projectId: id,
      images: [image(1)],
      prompt: "a robot",
      autoPrompt: "",
      model: "m",
      parentNodeId: null,
    });
    expect(store().projects[0]?.name).toBe("My launch");
  });

  test("addGeneration saves into its own session when another one is open", async () => {
    const a = await store().createProject("A");
    const b = await store().createProject("B");
    await store().openProject(a);
    const node = await store().addGeneration({
      projectId: b,
      images: [image(5)],
      prompt: "p",
      autoPrompt: "",
      model: "m",
      parentNodeId: null,
    });
    expect(store().openGraph?.nodes).toEqual([]);
    expect((await loadProjectGraph(b)).nodes.map((n) => n.id)).toEqual([node]);
  });

  test("two generations that finish together both stay in the tree", async () => {
    const id = await store().createProject("P");
    await store().openProject(id);
    const add = (prompt: string) =>
      store().addGeneration({
        projectId: id,
        images: [image(1)],
        prompt,
        autoPrompt: "",
        model: "m",
        parentNodeId: null,
      });
    await Promise.all([add("one"), add("two")]);
    expect((await loadProjectGraph(id)).nodes.map((n) => n.prompt)).toEqual([
      "one",
      "two",
    ]);
  });

  test("openProject keeps the error when the tree cannot be read", async () => {
    const id = await store().createProject("P");
    fake.files.set(
      `${APP_DATA_DIR}/ai-projects/${id}/graph.json`,
      new TextEncoder().encode("{ not json")
    );
    await store().openProject(id);
    expect(store().openGraph).toBeNull();
    expect(store().openError).toBeTruthy();
  });

  test("setActiveNode persists the selection", async () => {
    const id = await store().createProject("P");
    await store().openProject(id);
    const node = await store().addGeneration({
      projectId: id,
      images: [],
      prompt: "p",
      autoPrompt: "",
      model: "m",
      parentNodeId: null,
    });
    await store().setActiveNode(null);
    expect((await loadProjectGraph(id)).activeNodeId).toBeNull();
    await store().setActiveNode(node, 2);
    const saved = await loadProjectGraph(id);
    expect(saved.activeNodeId).toBe(node);
    expect(saved.activeImageIndex).toBe(2);
  });

  test("without an open project, setActiveNode does nothing", async () => {
    await store().setActiveNode("x");
    expect(fake.files.size).toBe(0);
  });

  test("removing the open project closes it, removing another keeps it open", async () => {
    const a = await store().createProject("A");
    const b = await store().createProject("B");
    await store().openProject(a);
    await store().removeProject(b);
    expect(store().openProjectId).toBe(a);
    await store().removeProject(a);
    expect(store().openProjectId).toBeNull();
    expect(store().openGraph).toBeNull();
    expect(store().projects).toEqual([]);
  });

  test("renameProject refreshes the list", async () => {
    const id = await store().createProject("Old");
    await store().renameProject(id, "New");
    expect(store().projects[0]?.name).toBe("New");
  });

  // Regression: addGeneration used to write the new layout into the node
  // objects of the previous openGraph, changing the earlier state in place.
  test("addGeneration leaves the previous graph snapshot untouched", async () => {
    const id = await store().createProject("P");
    await store().openProject(id);
    const add = (parentNodeId: string | null) =>
      store().addGeneration({
        projectId: id,
        images: [],
        prompt: "p",
        autoPrompt: "",
        model: "m",
        parentNodeId,
      });
    const root = await add(null);
    await add(root);
    const before = store().openGraph;
    const rootBefore = { ...before?.nodes[0]?.position };
    // A second child moves the root to the middle of its two children.
    await add(root);
    expect(store().openGraph?.nodes[0]?.position).not.toEqual(
      rootBefore as never
    );
    expect(before?.nodes[0]?.position).toEqual(rootBefore as never);
  });
});
