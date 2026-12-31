// Puts the demo's stand-ins where the Tauri runtime would be, so the app's
// own `invoke`, plugin and event calls work in a plain browser tab. Must run
// before any app module is imported.

import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { appCommand } from "./commands";
import { type InvokeOptions, pluginCommand } from "./plugins";
import { sqlCommand } from "./sql";
import { urlFor } from "./vfs";

const PLUGIN_COMMAND = /^plugin:([^|]+)\|(.+)$/;

const handle = async (
  cmd: string,
  args: unknown,
  options?: InvokeOptions
): Promise<unknown> => {
  if (cmd === "write_export") {
    // An export sends the file as bytes and its place in a header
    const target = new URLSearchParams(options?.headers?.["x-target"]);
    const path = encodeURIComponent(target.get("path") ?? "");
    return await pluginCommand("fs", "write_file", args, { headers: { path } });
  }
  const plugin = PLUGIN_COMMAND.exec(cmd);
  if (!plugin) {
    return await appCommand(cmd, (args ?? {}) as Record<string, unknown>);
  }
  const [, pluginName, name] = plugin;
  if (pluginName === "sql") {
    return sqlCommand(name, (args ?? {}) as Record<string, unknown>);
  }
  return await pluginCommand(pluginName, name, args, options);
};

type Invoke = (
  cmd: string,
  args: unknown,
  options?: InvokeOptions
) => Promise<unknown>;

export const installDemoRuntime = (): void => {
  mockWindows("main");
  mockIPC(() => null, { shouldMockEvents: true });
  const internals = (
    window as unknown as { __TAURI_INTERNALS__: Record<string, unknown> }
  ).__TAURI_INTERNALS__;
  const eventInvoke = internals.invoke as Invoke;
  const invoke: Invoke = (cmd, args, options) =>
    cmd.startsWith("plugin:event|listen") ||
    cmd.startsWith("plugin:event|unlisten") ||
    cmd === "plugin:event|emit"
      ? eventInvoke(cmd, args, options)
      : handle(cmd, args, options);
  internals.invoke = invoke;
  internals.convertFileSrc = (filePath: string) => urlFor(filePath);
};
