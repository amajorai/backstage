import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/**
 * Frontend side of the local MCP bridge (`src-tauri/src/http_bridge.rs`).
 * The webview never calls the bridge over HTTP: status and token go through
 * Tauri commands, so the bridge can refuse every browser origin.
 */

export type BridgeState = "stopped" | "starting" | "running" | "error";

export interface BridgeStatus {
  error: string | null;
  port: number;
  state: BridgeState;
  /** False when the token lives in memory only (secure storage failed). */
  tokenPersisted: boolean;
}

const STATUS_EVENT = "mcp-bridge-status";

export const getBridgeStatus = (): Promise<BridgeStatus> =>
  invoke<BridgeStatus>("mcp_bridge_status");

/** Starts or stops the listener. Starting again applies a changed port. */
export const setBridgeEnabled = (enabled: boolean): Promise<BridgeStatus> =>
  invoke<BridgeStatus>("mcp_bridge_set_enabled", { enabled });

/** The per-install token in clear text. Call only on a user action. */
export const revealBridgeToken = (): Promise<string> =>
  invoke<string>("mcp_bridge_token_reveal");

/** Replaces the token. Agents holding the old one get 401 from then on. */
export const rotateBridgeToken = (): Promise<string> =>
  invoke<string>("mcp_bridge_token_rotate");

export const onBridgeStatus = (
  handler: (status: BridgeStatus) => void
): Promise<UnlistenFn> =>
  listen<BridgeStatus>(STATUS_EVENT, (event) => {
    handler(event.payload);
  });

export const describeBridgeStatus = (status: BridgeStatus | null): string => {
  if (!status) {
    return "Checking status...";
  }
  if (status.state === "running") {
    return `Running on 127.0.0.1:${status.port}`;
  }
  if (status.state === "starting") {
    return `Starting on 127.0.0.1:${status.port}`;
  }
  if (status.state === "error") {
    return status.error ?? `Could not start on port ${status.port}`;
  }
  return "Stopped";
};
