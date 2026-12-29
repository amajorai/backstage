// The Tauri calls of the iroh transport. In a file of its own, loaded with
// the rest of a session: solo editing never loads it.

import { Channel, invoke } from "@tauri-apps/api/core";
import type { CollabCalls } from "@/collab/iroh-transport";

export const tauriCalls: CollabCalls = {
  invoke: (command, args, headers) =>
    invoke(command, args, headers ? { headers } : undefined),
  channel: (onMessage) => new Channel(onMessage),
};
