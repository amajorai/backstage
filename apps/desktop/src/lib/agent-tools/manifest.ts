// The tool manifests, the single source of truth for every agent tool.
// Rust reads the same files with `include_str!`
// (`src-tauri/src/tools/mod.rs`). To add a tool: add its entry to a manifest,
// add its handler (webview: the domain file next to this one; Rust:
// `rust_handler`), and the parity tests on both sides hold you to it.

import imageManifest from "../../../src-tauri/tools/image.json";
import jobsManifest from "../../../src-tauri/tools/jobs.json";
import recordingManifest from "../../../src-tauri/tools/recording.json";
import styleManifest from "../../../src-tauri/tools/style.json";
import videoManifest from "../../../src-tauri/tools/video.json";

export const TOOL_MANIFEST_SCHEMA_VERSION = 1;

export type ToolDomain = "image" | "recording" | "video" | "style" | "jobs";
export type ToolExecutor = "webview" | "rust";
export type ToolRisk = "read" | "write" | "destructive";

export interface ToolManifestEntry {
  /**
   * "capture" tools start a screen, camera or microphone capture, "share"
   * tools hand the agent pictures of the user's videos.
   */
  confirm?: "risk" | "capture" | "share";
  description: string;
  executor: ToolExecutor;
  inputSchema: Record<string, unknown>;
  longRunning?: boolean;
  name: string;
  risk: ToolRisk;
  timeoutMs: number;
  title: string;
}

export interface ToolManifest {
  domain: ToolDomain;
  schemaVersion: number;
  tools: ToolManifestEntry[];
}

// JSON imports are typed with plain `string` fields, so the literal unions
// above cannot be checked by the compiler. `__tests__/manifest.test.ts`
// checks every value at run time instead.
export const TOOL_MANIFESTS = [
  imageManifest,
  recordingManifest,
  videoManifest,
  styleManifest,
  jobsManifest,
] as unknown as readonly ToolManifest[];

export const toolsOfDomain = (domain: ToolDomain): ToolManifestEntry[] =>
  TOOL_MANIFESTS.find((manifest) => manifest.domain === domain)?.tools ?? [];

export const allTools = (): ToolManifestEntry[] =>
  TOOL_MANIFESTS.flatMap((manifest) => manifest.tools);
