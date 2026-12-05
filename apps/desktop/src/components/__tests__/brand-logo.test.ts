import { describe, expect, test } from "bun:test";
import { agentBrand } from "../brand-logo";

describe("agentBrand", () => {
  test("reads the preset agents by name", () => {
    expect(agentBrand({ name: "Claude Code" })).toBe("claude-code");
    expect(agentBrand({ name: "Gemini CLI" })).toBe("gemini");
    expect(agentBrand({ name: "OpenAI Codex" })).toBe("codex");
    expect(agentBrand({ name: "Cursor" })).toBe("cursor");
  });

  test("reads a renamed agent by the command that starts it", () => {
    expect(
      agentBrand({
        name: "Writer",
        command: "npx",
        args: ["-y", "@zed-industries/claude-code-acp"],
      })
    ).toBe("claude-code");
    expect(agentBrand({ name: "Helper", command: "cursor-agent" })).toBe(
      "cursor"
    );
  });

  test("gives no logo to an agent it does not know", () => {
    expect(agentBrand({ name: "My own agent", command: "my-agent" })).toBe(
      null
    );
  });
});
