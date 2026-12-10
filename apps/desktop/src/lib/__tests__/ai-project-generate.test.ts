import { describe, expect, test } from "bun:test";
import {
  autoPromptFor,
  BRANCH_INSTRUCTION,
  branchSourceFor,
  failureMessage,
  imageRequestFor,
  OFFLINE_MESSAGE,
  pickedImageIndex,
  promptToSend,
  runGenerations,
} from "@/lib/ai-project-generate";
import type { AiProjectGraph } from "@/lib/ai-project-storage";

const MODEL = { providerId: "google", modelId: "gemini-2.5-flash-image" };
const PICTURE = "data:image/png;base64,iVBORw0KGgo=";

describe("pickedImageIndex", () => {
  const graph = (
    activeImageIndex: number | undefined,
    imageCount: number
  ): AiProjectGraph => ({
    schemaVersion: 1,
    activeNodeId: "n",
    ...(activeImageIndex === undefined ? {} : { activeImageIndex }),
    nodes: [
      {
        id: "n",
        parentId: null,
        position: { x: 0, y: 0 },
        prompt: "p",
        autoPrompt: "",
        model: "m",
        imageCount,
        timestamp: 1,
      },
    ],
  });

  test("keeps the picked image inside the active generation", () => {
    expect(pickedImageIndex(graph(1, 3))).toBe(1);
    expect(pickedImageIndex(graph(undefined, 3))).toBe(0);
    expect(pickedImageIndex(graph(5, 2))).toBe(1);
    expect(pickedImageIndex(graph(-1, 2))).toBe(0);
    expect(pickedImageIndex(graph(2, 0))).toBe(0);
  });
});

describe("prompts", () => {
  test("a branch is told to edit its image; a new tree gets no instruction", () => {
    expect(autoPromptFor(true)).toBe(BRANCH_INSTRUCTION);
    expect(autoPromptFor(false)).toBe("");
  });

  test("the sent prompt joins the instruction and the trimmed user text", () => {
    expect(promptToSend("Edit it.", "  add a hat ")).toBe("Edit it. add a hat");
    expect(promptToSend("", "a cat")).toBe("a cat");
  });
});

describe("runGenerations", () => {
  test("keeps the images that came back in request order and counts failures", async () => {
    const seen: number[] = [];
    const outcome = await runGenerations({
      count: 3,
      generate: async (index) => {
        if (index === 1) {
          throw new Error("Resource exhausted");
        }
        // The last call finishes first; the order must still hold.
        await new Promise((resolve) =>
          setTimeout(resolve, index === 0 ? 5 : 0)
        );
        return `image-${index}`;
      },
      onImage: (done) => seen.push(done),
    });
    expect(outcome).toEqual({
      images: ["image-0", "image-2"],
      failed: 1,
      firstError: "Resource exhausted",
    });
    expect(seen).toEqual([1, 2]);
  });

  test("the message names how many images failed when some came back", () => {
    const outcome = { images: ["a"], failed: 2, firstError: "Quota" };
    expect(failureMessage(outcome, false)).toBe("2 images failed: Quota");
    expect(failureMessage({ ...outcome, failed: 1 }, false)).toBe(
      "1 image failed: Quota"
    );
    expect(failureMessage({ ...outcome, images: [] }, false)).toBe("Quota");
  });

  test("offline, the network error is replaced by a plain offline message", () => {
    const outcome = { images: [], failed: 1, firstError: "fetch failed" };
    expect(failureMessage(outcome, true)).toBe(OFFLINE_MESSAGE);
    expect(failureMessage({ ...outcome, images: ["a"] }, true)).toBe(
      `1 image failed: ${OFFLINE_MESSAGE}`
    );
  });

  test("no message when nothing failed or the only failures were stops", () => {
    expect(
      failureMessage({ images: ["a"], failed: 0, firstError: null }, true)
    ).toBeNull();
    expect(
      failureMessage({ images: [], failed: 2, firstError: null }, false)
    ).toBeNull();
  });

  test("a stop is a failure but not an error to show", async () => {
    const outcome = await runGenerations({
      count: 2,
      generate: () => {
        const err = new Error("The operation was aborted");
        err.name = "AbortError";
        return Promise.reject(err);
      },
    });
    expect(outcome).toEqual({ images: [], failed: 2, firstError: null });
  });
});

describe("branching", () => {
  test("a branch sends its source image with the edit instruction", () => {
    const signal = new AbortController().signal;
    const request = imageRequestFor({
      prompt: " make the sky stormy ",
      source: { nodeId: "n1", imageIndex: 1, image: PICTURE },
      model: MODEL,
      abortSignal: signal,
    });
    expect(request).toEqual({
      prompt: `${BRANCH_INSTRUCTION} make the sky stormy`,
      inputImages: [PICTURE],
      model: MODEL,
      abortSignal: signal,
    });
  });

  test("a new tree sends no image and only the prompt", () => {
    const request = imageRequestFor({
      prompt: "a robot",
      source: null,
      model: MODEL,
    });
    expect(request.prompt).toBe("a robot");
    expect(request).not.toHaveProperty("inputImages");
  });

  test("the source is the picked image of the picked generation", () => {
    const images = ["data:a", "data:b", "data:c"];
    expect(branchSourceFor("n1", 2, images)).toEqual({
      nodeId: "n1",
      imageIndex: 2,
      image: "data:c",
    });
  });

  test("no source for a new tree, while images load, or for a missing file", () => {
    expect(branchSourceFor(null, 0, ["data:a"])).toBeNull();
    expect(branchSourceFor("n1", 0, undefined)).toBeNull();
    expect(branchSourceFor("n1", 1, ["data:a", null])).toBeNull();
    expect(branchSourceFor("n1", 4, ["data:a"])).toBeNull();
  });
});
