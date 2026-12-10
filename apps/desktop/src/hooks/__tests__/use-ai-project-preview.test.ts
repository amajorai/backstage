import { describe, expect, test } from "bun:test";
import {
  coverPosition,
  latestPrompt,
  pickPreviewNode,
  previewImageIndex,
} from "@/hooks/use-ai-project-preview";
import type {
  AiGenerationNode,
  AiProjectGraph,
} from "@/lib/ai-project-storage";

const node = (
  id: string,
  timestamp: number,
  imageCount = 1
): AiGenerationNode => ({
  id,
  parentId: null,
  position: { x: 0, y: 0 },
  prompt: "",
  autoPrompt: "",
  model: "test",
  imageCount,
  timestamp,
});

const graph = (
  nodes: AiGenerationNode[],
  activeNodeId: string | null = null
): AiProjectGraph => ({ schemaVersion: 1, nodes, activeNodeId });

describe("pickPreviewNode", () => {
  test("a session without generations has no preview", () => {
    expect(pickPreviewNode(graph([]))).toBeNull();
  });

  test("the open generation shows the session", () => {
    const picked = pickPreviewNode(
      graph([node("a", 1), node("b", 2), node("c", 3)], "b")
    );
    expect(picked?.id).toBe("b");
  });

  test("without an open generation the newest one shows it", () => {
    const picked = pickPreviewNode(
      graph([node("a", 5), node("b", 9), node("c", 3)])
    );
    expect(picked?.id).toBe("b");
  });

  test("a generation without saved images is skipped", () => {
    const picked = pickPreviewNode(graph([node("a", 1), node("b", 9, 0)], "b"));
    expect(picked?.id).toBe("a");
  });

  test("only generations without images give no preview", () => {
    expect(pickPreviewNode(graph([node("a", 1, 0)]))).toBeNull();
  });
});

describe("previewImageIndex", () => {
  test("the open generation shows the image picked in it", () => {
    const g = { ...graph([node("a", 1, 3)], "a"), activeImageIndex: 2 };
    expect(previewImageIndex(g, node("a", 1, 3))).toBe(2);
  });

  test("a pick past the generation's images falls back to its last", () => {
    const g = { ...graph([node("a", 1, 2)], "a"), activeImageIndex: 4 };
    expect(previewImageIndex(g, node("a", 1, 2))).toBe(1);
  });

  test("another generation shows its first image", () => {
    const g = {
      ...graph([node("a", 1, 3), node("b", 2)], "b"),
      activeImageIndex: 1,
    };
    expect(previewImageIndex(g, node("a", 1, 3))).toBe(0);
  });
});

describe("latestPrompt", () => {
  const withPrompt = (
    id: string,
    timestamp: number,
    prompt: string,
    autoPrompt = ""
  ): AiGenerationNode => ({ ...node(id, timestamp, 0), prompt, autoPrompt });

  test("a session without generations has no prompt", () => {
    expect(latestPrompt(graph([]))).toBeNull();
  });

  test("the newest prompt is shown, trimmed", () => {
    expect(
      latestPrompt(
        graph([withPrompt("a", 1, "old"), withPrompt("b", 7, "  a fox  ")])
      )
    ).toBe("a fox");
  });

  test("a suggested prompt stands in when none was typed", () => {
    expect(latestPrompt(graph([withPrompt("a", 1, "", "a lake")]))).toBe(
      "a lake"
    );
  });

  test("generations with blank prompts are skipped", () => {
    expect(
      latestPrompt(graph([withPrompt("a", 1, "kept"), withPrompt("b", 9, " ")]))
    ).toBe("kept");
  });
});

describe("coverPosition", () => {
  test("the same session always opens on the same colours", () => {
    expect(coverPosition("f8fb63d4")).toBe(coverPosition("f8fb63d4"));
  });

  test("it stays along the gradient", () => {
    for (const id of ["", "a", "f8fb63d4-eeb5-47a4-9a48-7d6e626504a4", "zz"]) {
      const at = coverPosition(id);
      expect(at).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThan(100);
    }
  });
});
