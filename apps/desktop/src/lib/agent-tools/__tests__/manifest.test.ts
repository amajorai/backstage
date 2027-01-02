import { describe, expect, test } from "bun:test";
import { createImageHandlers } from "@/lib/agent-tools/image";
import type { ImageToolHost } from "@/lib/agent-tools/image-host";
import {
  allTools,
  TOOL_MANIFEST_SCHEMA_VERSION,
  TOOL_MANIFESTS,
  type ToolDomain,
  toolsOfDomain,
} from "@/lib/agent-tools/manifest";
import {
  createStyleHandlers,
  type StyleToolHost,
} from "@/lib/agent-tools/style";
import type { ToolHandlerTable } from "@/lib/agent-tools/types";
import {
  createVideoHandlers,
  type VideoToolHost,
} from "@/lib/agent-tools/video";

// The keywords the hand-written validator in `src-tauri/src/tools/validate.rs`
// understands. A manifest that uses anything else fails here, so no keyword
// is ever skipped silently on the Rust side.
const SCHEMA_KEYWORDS = new Set([
  "type",
  "properties",
  "required",
  "additionalProperties",
  "enum",
  "minimum",
  "maximum",
  "minLength",
  "maxLength",
  "items",
  "minItems",
  "maxItems",
  "description",
  "default",
]);
const SCHEMA_TYPES = new Set([
  "object",
  "array",
  "string",
  "number",
  "integer",
  "boolean",
]);
const DOMAINS: ToolDomain[] = ["image", "recording", "video", "style", "jobs"];
const TOOL_NAME = /^backstage_[a-z0-9_]+$/;
const MAX_TOOL_NAME_LENGTH = 64;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 600_000;
const EM_DASH = "—";

type Schema = Record<string, unknown>;

/** Every problem of a schema node and the nodes below it. */
const schemaProblems = (schema: unknown, path: string): string[] => {
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) {
    return [`${path}: not an object`];
  }
  const node = schema as Schema;
  const problems: string[] = [];
  for (const key of Object.keys(node)) {
    if (!SCHEMA_KEYWORDS.has(key)) {
      problems.push(`${path}: keyword "${key}" is not supported`);
    }
  }
  if (typeof node.type !== "string" || !SCHEMA_TYPES.has(node.type)) {
    problems.push(`${path}: missing or unknown type`);
  }
  if (node.type === "object") {
    if (node.additionalProperties !== false) {
      problems.push(`${path}: additionalProperties must be false`);
    }
    const properties = (node.properties ?? {}) as Record<string, unknown>;
    const required = node.required;
    if (Array.isArray(required)) {
      for (const key of required) {
        if (!(typeof key === "string" && key in properties)) {
          problems.push(`${path}: required "${String(key)}" is not a property`);
        }
      }
    } else {
      problems.push(`${path}: required must be an array`);
    }
    for (const [key, child] of Object.entries(properties)) {
      problems.push(...schemaProblems(child, `${path}.${key}`));
    }
  }
  if (node.type === "array") {
    if (node.items === undefined) {
      problems.push(`${path}: an array needs items`);
    } else {
      problems.push(...schemaProblems(node.items, `${path}[]`));
    }
    if (typeof node.maxItems !== "number") {
      problems.push(`${path}: an array needs maxItems`);
    }
  }
  if (
    node.type === "string" &&
    node.enum === undefined &&
    typeof node.maxLength !== "number"
  ) {
    problems.push(`${path}: a free string needs maxLength`);
  }
  if (
    (node.type === "number" || node.type === "integer") &&
    !(typeof node.minimum === "number" && typeof node.maximum === "number")
  ) {
    problems.push(`${path}: a number needs minimum and maximum`);
  }
  return problems;
};

/** A host that is never called: the parity test only reads the table's keys. */
const unusedImageHost = new Proxy(
  {},
  {
    get: () => () => {
      throw new Error("not used by this test");
    },
  }
) as ImageToolHost;

const unusedVideoHost: VideoToolHost = {
  activeVideo: () => {
    throw new Error("not used by this test");
  },
  context: new Proxy(
    {},
    {
      get: () => {
        throw new Error("not used by this test");
      },
    }
  ) as VideoToolHost["context"],
};

const WEBVIEW_HANDLERS: Record<ToolDomain, ToolHandlerTable> = {
  image: createImageHandlers(unusedImageHost),
  recording: {},
  video: createVideoHandlers(unusedVideoHost),
  style: createStyleHandlers({
    ...unusedVideoHost,
    loadStill: () => Promise.reject(new Error("not used by this test")),
    thumbnails: {
      activeImage: () => null,
      draw: () => Promise.reject(new Error("not used by this test")),
      picture: {
        open: () => Promise.reject(new Error("not used by this test")),
        findText: () => Promise.reject(new Error("not used by this test")),
      },
    },
  } satisfies StyleToolHost),
  jobs: {},
};

describe("tool manifests", () => {
  test("there is one manifest per domain, at the schema version this build reads", () => {
    expect(TOOL_MANIFESTS.map((manifest) => manifest.domain).sort()).toEqual(
      [...DOMAINS].sort()
    );
    for (const manifest of TOOL_MANIFESTS) {
      expect(manifest.schemaVersion).toBe(TOOL_MANIFEST_SCHEMA_VERSION);
      expect(Array.isArray(manifest.tools)).toBe(true);
    }
  });

  test("tool names are unique and well formed", () => {
    const names = allTools().map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(TOOL_NAME.test(name)).toBe(true);
      expect(name.length).toBeLessThanOrEqual(MAX_TOOL_NAME_LENGTH);
    }
  });

  test("every tool states its executor, risk, timeout and texts", () => {
    for (const tool of allTools()) {
      expect(["webview", "rust"]).toContain(tool.executor);
      expect(["read", "write", "destructive"]).toContain(tool.risk);
      expect([undefined, "risk", "capture", "share"]).toContain(tool.confirm);
      expect(Number.isInteger(tool.timeoutMs)).toBe(true);
      expect(tool.timeoutMs).toBeGreaterThanOrEqual(MIN_TIMEOUT_MS);
      expect(tool.timeoutMs).toBeLessThanOrEqual(MAX_TIMEOUT_MS);
      expect(tool.title.trim().length).toBeGreaterThan(0);
      expect(tool.description.trim().length).toBeGreaterThan(0);
      expect(tool.title.includes(EM_DASH)).toBe(false);
      expect(tool.description.includes(EM_DASH)).toBe(false);
    }
  });

  test("a tool that starts a capture is never marked read", () => {
    for (const tool of allTools()) {
      if (tool.confirm === "capture") {
        expect(tool.risk).not.toBe("read");
      }
    }
  });

  test("every input schema is closed, bounded and uses only supported keywords", () => {
    for (const tool of allTools()) {
      expect(schemaProblems(tool.inputSchema, tool.name)).toEqual([]);
      expect(tool.inputSchema.type).toBe("object");
    }
  });

  test("every webview tool has a handler and every handler has a manifest entry", () => {
    for (const domain of DOMAINS) {
      const declared = toolsOfDomain(domain)
        .filter((tool) => tool.executor === "webview")
        .map((tool) => tool.name)
        .sort();
      const handled = Object.keys(WEBVIEW_HANDLERS[domain]).sort();
      expect(handled).toEqual(declared);
    }
  });

  test("the generic job tools run in Rust", () => {
    for (const tool of toolsOfDomain("jobs")) {
      expect(tool.executor).toBe("rust");
    }
  });
});
