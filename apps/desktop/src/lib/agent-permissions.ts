// Frontend side of the tool permission layer
// (`src-tauri/src/tools/permissions.rs`): the prompts an agent's tool call
// can raise, and the policy that decides when a prompt is raised.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type PermissionDecision = "allow_once" | "allow_always" | "deny";
export type PermissionCaller = "external" | "in-app";

export interface PermissionRequest {
  /** False for a capture: it is asked every time. */
  allowAlways: boolean;
  caller: PermissionCaller;
  /** True when the tool starts a screen, camera or microphone capture. */
  capture: boolean;
  expiresInSecs: number;
  requestId: string;
  risk: "read" | "write" | "destructive";
  /** True when the tool hands the agent pictures of the user's videos. */
  share: boolean;
  /** The tool's arguments, shortened by Rust. */
  summary: string;
  title: string;
  tool: string;
}

export type PolicyMode = "allow" | "ask" | "deny";
export type PolicyClass =
  | "read"
  | "write"
  | "destructive"
  | "capture"
  | "share";
export type CallerPolicy = Record<PolicyClass, PolicyMode>;

export interface AgentToolPolicy {
  external: CallerPolicy;
  inApp: CallerPolicy;
  schemaVersion: number;
}

export type PolicyCallerKey = "external" | "inApp";

const REQUEST_EVENT = "agent-permission-request";
const RESOLVED_EVENT = "agent-permission-resolved";

export const getPendingPermissions = (): Promise<PermissionRequest[]> =>
  invoke<PermissionRequest[]>("agent_permission_pending");

export const respondToPermission = (
  requestId: string,
  decision: PermissionDecision
): Promise<void> =>
  invoke<void>("agent_permission_respond", { requestId, decision });

export const onPermissionRequest = (
  handler: (request: PermissionRequest) => void
): Promise<UnlistenFn> =>
  listen<PermissionRequest>(REQUEST_EVENT, (event) => {
    handler(event.payload);
  });

/** A prompt was answered or ran out of time. */
export const onPermissionResolved = (
  handler: (requestId: string) => void
): Promise<UnlistenFn> =>
  listen<{ requestId: string }>(RESOLVED_EVENT, (event) => {
    handler(event.payload.requestId);
  });

export const getToolPolicy = (): Promise<AgentToolPolicy> =>
  invoke<AgentToolPolicy>("agent_policy_get");

/** Saves the given modes and returns the policy that is in force afterwards. */
export const setToolPolicy = (
  policy: Partial<Record<PolicyCallerKey, Partial<CallerPolicy>>>
): Promise<AgentToolPolicy> =>
  invoke<AgentToolPolicy>("agent_policy_set", { policy });

export const describeCaller = (caller: PermissionCaller): string =>
  caller === "in-app"
    ? "The assistant inside Backstage"
    : "An agent connected from outside Backstage";

export interface PolicyClassInfo {
  help: string;
  id: PolicyClass;
  label: string;
  /** The modes the user can pick. A capture can never be "allow". */
  modes: PolicyMode[];
}

export const POLICY_CLASSES: PolicyClassInfo[] = [
  {
    id: "read",
    label: "Look",
    help: "Read projects, layers and settings, take screenshots of the canvas",
    modes: ["allow", "ask", "deny"],
  },
  {
    id: "write",
    label: "Edit",
    help: "Add and change layers, clips and zooms, open and create projects, export into Backstage's export folder",
    modes: ["allow", "ask", "deny"],
  },
  {
    id: "destructive",
    label: "Delete or overwrite",
    help: "Remove layers and clips, save over a project, resize the canvas, discard a recording",
    modes: ["allow", "ask", "deny"],
  },
  {
    id: "capture",
    label: "Record",
    help: "Start a recording of the screen, a window, the camera or the microphone. Always asks.",
    modes: ["ask", "deny"],
  },
  {
    id: "share",
    label: "See your videos",
    help: "Look at stills of your reference videos. The agent sends them to the AI provider it uses.",
    modes: ["allow", "ask", "deny"],
  },
];

export const POLICY_MODE_LABELS: Record<PolicyMode, string> = {
  allow: "Allow",
  ask: "Ask me",
  deny: "Never",
};

/** Adds a request to the queue unless it is already there. */
export const enqueuePermission = (
  queue: readonly PermissionRequest[],
  request: PermissionRequest
): PermissionRequest[] =>
  queue.some((queued) => queued.requestId === request.requestId)
    ? [...queue]
    : [...queue, request];

export const dropPermission = (
  queue: readonly PermissionRequest[],
  requestId: string
): PermissionRequest[] =>
  queue.filter((queued) => queued.requestId !== requestId);
