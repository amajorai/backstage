// What a tool handler in the webview gives back to Rust
// (`agent_tool_result`, `src-tauri/src/tools/mod.rs`). Rust checks the shape
// again before it reaches an agent.

export type ToolImageMimeType = "image/png" | "image/jpeg" | "image/webp";

export type ToolContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: ToolImageMimeType };

export interface ToolOutcome {
  content: ToolContent[];
  isError: boolean;
  structuredContent?: Record<string, unknown>;
}

export type ToolArgs = Record<string, unknown>;

export type ToolHandler = (
  args: ToolArgs
) => ToolOutcome | Promise<ToolOutcome>;

export type ToolHandlerTable = Record<string, ToolHandler>;

/** One event `agent-tool-call` from Rust. */
export interface AgentToolCall {
  arguments: ToolArgs;
  callId: string;
  /** "external" or "in-app". */
  caller?: string;
  toolName: string;
}

/** An image for an image content block: base64 without a `data:` prefix. */
export interface ToolImage {
  data: string;
  mimeType: ToolImageMimeType;
}

/**
 * A successful result. The object travels as `structuredContent` and, for
 * clients that read only text, as one JSON text block.
 */
export const ok = (data: Record<string, unknown> = {}): ToolOutcome => {
  const structuredContent = { success: true, ...data };
  return {
    content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    structuredContent,
    isError: false,
  };
};

/** A successful result that shows the agent an image, with its facts as JSON. */
export const okWithImage = (
  data: Record<string, unknown>,
  image: ToolImage
): ToolOutcome => {
  const structuredContent = { success: true, ...data };
  return {
    content: [
      { type: "image", data: image.data, mimeType: image.mimeType },
      { type: "text", text: JSON.stringify(structuredContent) },
    ],
    structuredContent,
    isError: false,
  };
};

/** A failed call. `isError` is true, so the model sees that it failed. */
export const fail = (message: string): ToolOutcome => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

export const errorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === "string" ? error : String(error);
};

// Argument readers. Rust has already checked the arguments against the
// tool's schema; these keep the handlers typed without a cast per field.

export const str = (args: ToolArgs, key: string): string | undefined => {
  const value = args[key];
  return typeof value === "string" ? value : undefined;
};

export const num = (args: ToolArgs, key: string): number | undefined => {
  const value = args[key];
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
};

export const bool = (args: ToolArgs, key: string): boolean | undefined => {
  const value = args[key];
  return typeof value === "boolean" ? value : undefined;
};

export const obj = (args: ToolArgs, key: string): ToolArgs | undefined => {
  const value = args[key];
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as ToolArgs)
    : undefined;
};

export const strList = (args: ToolArgs, key: string): string[] | undefined => {
  const value = args[key];
  if (!Array.isArray(value)) {
    return;
  }
  return value.filter((item): item is string => typeof item === "string");
};

/** Copies the listed keys that are present in `args` into a new object. */
export const pick = (
  args: ToolArgs,
  keys: readonly string[]
): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (args[key] !== undefined) {
      out[key] = args[key];
    }
  }
  return out;
};
