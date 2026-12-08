import { describe, expect, test } from "bun:test";
import { pickPreviewNode } from "@/hooks/use-ai-project-preview";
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
