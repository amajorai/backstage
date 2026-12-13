import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeGemini } from "@/test-support/fake-gemini";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { until } from "@/test-support/until";

// The toast library adds its CSS when it loads if a document exists, so it
// loads before the browser fakes. The gallery and settings stores load while
// they are imported: the browser fakes go in before them, and the preview
// migration is marked as done.
const { toast } = await import("@yusufceng1z/ding-react");
const showError = toast.error;
const toasts: unknown[] = [];
toast.error = (title: string, options?: object) => {
  toasts.push({ title, ...options });
  return "toast-1";
};
afterAll(() => {
  toast.error = showError;
});
const browser = installFakeBrowser();
browser.storage.set("previewMigrationV3", "1");
const fake = await installFakeTauri();
const gemini = await installFakeGemini();
const { useAutoRenameQueue } = await import("@/stores/use-auto-rename-queue");
const { useBackgroundRemovalQueue } = await import(
  "@/stores/use-background-removal-queue"
);
const { useGalleryStore } = await import("@/stores/use-gallery-store");
const { useTrashStore } = await import("@/stores/use-trash-store");
const { useAppSettingsStore } = await import("@/stores/use-app-settings-store");
const { useAiSettingsStore } = await import("@/stores/use-ai-settings-store");
await Promise.all([
  useGalleryStore.getState().loadFromDb(),
  useTrashStore.getState().loadFromDb(),
]);
await until(
  () =>
    useGalleryStore.getState().isLoaded && useTrashStore.getState().isLoaded,
  "gallery start up"
);

const IMAGE = "data:image/png;base64,UElYRUxT";
const AGENT = {
  id: "agent-1",
  name: "Local agent",
  command: "agent",
  args: ["--acp"],
  envVars: [
    { key: " TOKEN ", value: "secret" },
    { key: "  ", value: "ignored" },
  ],
};

const blank = {
  gallery: useGalleryStore.getState(),
  rename: useAutoRenameQueue.getState(),
  removal: useBackgroundRemovalQueue.getState(),
  settings: useAppSettingsStore.getState(),
  ai: useAiSettingsStore.getState(),
};

/** What the queues asked of the gallery. */
let renamed: [string, string][] = [];
let added: [string, string | undefined][] = [];
let images: Record<string, string> = {};

beforeEach(() => {
  toasts.length = 0;
  renamed = [];
  added = [];
  images = { a: IMAGE, b: IMAGE };
  useGalleryStore.setState({
    loadFullImageForId: (id) => Promise.resolve(images[id] ?? null),
    updateThumbnailName: (id, name) => {
      renamed.push([id, name]);
      return Promise.resolve();
    },
    addThumbnail: (dataUrl, name) => {
      added.push([dataUrl, name]);
      return Promise.resolve("new-id");
    },
  });
});

afterEach(() => {
  useGalleryStore.setState(blank.gallery, true);
  useAutoRenameQueue.setState(blank.rename, true);
  useBackgroundRemovalQueue.setState(blank.removal, true);
  useAppSettingsStore.setState(blank.settings, true);
  // Settings > AI are read once and kept: each test starts unloaded, so its
  // own keys and its own "Active agent" decide the route.
  useAiSettingsStore.setState(blank.ai, true);
  fake.reset();
  gemini.reset();
});

const withGeminiKey = () => {
  fake.commands.set("secure_storage_retrieve", () => "gemini-key");
  fake.commands.set(
    "secure_storage_exists",
    (args) => args.key === "gemini_api_key"
  );
};

/**
 * Waits until every item is done or failed. Reading a fetch Response takes
 * real event loop turns, so this sleeps between checks (at most 2 s).
 */
const settled = async <T extends { status: string }>(queue: () => T[]) => {
  const isSettled = () =>
    queue().length > 0 &&
    queue().every((i) => i.status === "done" || i.status === "error");
  for (let turn = 0; turn < 400 && !isSettled(); turn++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  if (!isSettled()) {
    const statuses = queue().map((i) => i.status);
    throw new Error(`The queue did not settle: ${statuses.join(", ")}`);
  }
};

describe("auto rename queue", () => {
  const queue = () => useAutoRenameQueue.getState().queue;

  test("names each image with Gemini, in the order they were added", async () => {
    withGeminiKey();
    let call = 0;
    gemini.generate = () => [{ text: `"Title ${++call}"` }];

    useAutoRenameQueue.getState().addToQueue([
      { thumbnailId: "a", name: "First" },
      { thumbnailId: "b", name: "Second" },
    ]);
    await settled(queue);

    expect(renamed).toEqual([
      ["a", "Title 1"],
      ["b", "Title 2"],
    ]);
    expect(queue().map((i) => [i.status, i.result])).toEqual([
      ["done", "Title 1"],
      ["done", "Title 2"],
    ]);
    expect(useAutoRenameQueue.getState().isProcessing).toBe(false);
    const parts = (
      gemini.requests[0]?.body.contents as {
        parts: { inlineData?: { data: string; mimeType: string } }[];
      }[]
    )[0]?.parts;
    expect(parts?.[0]?.inlineData).toEqual({
      data: "UElYRUxT",
      mimeType: "image/png",
    });
  });

  test("the chosen agent names the image instead of Gemini", async () => {
    fake.commands.set("acp_prompt", () => "Agent title");
    useAppSettingsStore.setState({
      acpAgents: [AGENT],
      acpTextGenAgentId: AGENT.id,
    });

    useAutoRenameQueue
      .getState()
      .addToQueue([{ thumbnailId: "a", name: "First" }]);
    await settled(queue);

    expect(renamed).toEqual([["a", "Agent title"]]);
    expect(gemini.requests).toEqual([]);
    expect(
      fake.calls.find((c) => c.command === "acp_prompt")?.args
    ).toMatchObject({
      agentCommand: "agent",
      agentArgs: ["--acp"],
      envVars: { TOKEN: "secret" },
      imageData: "UElYRUxT",
      imageMimeType: "image/png",
    });
  });

  test("no agent and no key fails the item with a hint", async () => {
    fake.commands.set("secure_storage_retrieve", () => null);
    useAutoRenameQueue
      .getState()
      .addToQueue([{ thumbnailId: "a", name: "First" }]);
    await settled(queue);

    expect(queue()[0]?.status).toBe("error");
    expect(queue()[0]?.error).toContain(
      "Add a key for Google Gemini in Settings > AI"
    );
    expect(renamed).toEqual([]);
  });

  test("a missing image fails only that item", async () => {
    withGeminiKey();
    gemini.generate = () => [{ text: "Named" }];
    useAutoRenameQueue.getState().addToQueue([
      { thumbnailId: "gone", name: "Gone" },
      { thumbnailId: "b", name: "Kept" },
    ]);
    await settled(queue);

    expect(queue().map((i) => i.status)).toEqual(["error", "done"]);
    expect(queue()[0]?.error).toBe("Image not found");
    expect(renamed).toEqual([["b", "Named"]]);
  });

  test("clearCompleted and removeFromQueue keep the rest", () => {
    useAutoRenameQueue.setState({
      isProcessing: true,
      queue: [
        { id: "1", thumbnailId: "a", name: "A", status: "done" },
        { id: "2", thumbnailId: "b", name: "B", status: "error" },
        { id: "3", thumbnailId: "c", name: "C", status: "processing" },
        { id: "4", thumbnailId: "d", name: "D", status: "pending" },
      ],
    });
    useAutoRenameQueue.getState().clearCompleted();
    expect(queue().map((i) => i.id)).toEqual(["3", "4"]);
    useAutoRenameQueue.getState().removeFromQueue("4");
    expect(queue().map((i) => i.id)).toEqual(["3"]);
  });
});

describe("background removal queue", () => {
  const queue = () => useBackgroundRemovalQueue.getState().queue;

  test("a colour background is made with Gemini and saved as a new image", async () => {
    withGeminiKey();
    useAppSettingsStore.setState({ bgRemovalGeminiModel: "image-model" });
    gemini.generate = () => [
      { inlineData: { data: "TkVX", mimeType: "image/png" } },
    ];

    useBackgroundRemovalQueue
      .getState()
      .addColorBgToQueue([{ thumbnailId: "a", name: "Cat", color: "#ff0000" }]);
    await settled(queue);

    expect(queue()[0]).toMatchObject({
      status: "done",
      operation: "add-color-bg",
    });
    expect(added).toEqual([["data:image/png;base64,TkVX", "Cat (#ff0000 bg)"]]);
    expect(toasts).toEqual([]);
    expect(gemini.requests[0]?.model).toBe("image-model");
    expect(JSON.stringify(gemini.requests[0]?.body)).toContain(
      "solid flat #ff0000 color"
    );
  });

  test("without a Gemini key the item fails and nothing is added", async () => {
    fake.commands.set("secure_storage_retrieve", () => null);
    useBackgroundRemovalQueue
      .getState()
      .addColorBgToQueue([{ thumbnailId: "a", name: "Cat", color: "#000" }]);
    await settled(queue);

    expect(queue()[0]?.status).toBe("error");
    expect(queue()[0]?.error).toBe(
      "Gemini API key not set. Add it in Settings > AI, under API keys, next to Google Gemini."
    );
    expect(added).toEqual([]);
    expect(toasts).toEqual([
      {
        title:
          "Gemini API key not set. Add it in Settings > AI, under API keys, next to Google Gemini.",
      },
    ]);
  });

  test("a missing image fails the item before any work", async () => {
    useBackgroundRemovalQueue
      .getState()
      .addToQueue([{ thumbnailId: "gone", name: "Gone" }]);
    await settled(queue);

    expect(queue()[0]).toMatchObject({
      status: "error",
      operation: "remove-bg",
    });
    expect(queue()[0]?.error).toBe("Image data not found in file storage");
    expect(gemini.requests).toEqual([]);
  });
});
