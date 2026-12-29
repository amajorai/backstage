// Editing together in the browser harness: pages of one browser are the
// apps, joined by a BroadcastChannel in place of the network. Start the
// harness with VITE_BACKSTAGE_COLLAB=1 to get the button.
import { FakeIroh, type FakeWire } from "../src/collab/fake-iroh";

const createWire = (): FakeWire => {
  const channel = new BroadcastChannel("harness-collab");
  return {
    post: (packet) => channel.postMessage(packet),
    listen: (handler) => {
      channel.onmessage = (event) => handler(event.data);
    },
  };
};

let app: FakeIroh | undefined;

/** Answers the `collab_` commands; undefined for every other one. */
export const collabCommand = async (
  cmd: string,
  args: unknown,
  headers?: Record<string, string>
): Promise<{ value: unknown } | undefined> => {
  if (!cmd.startsWith("collab_")) {
    return undefined;
  }
  if (!app) {
    app = new FakeIroh(createWire());
    window.__harness.collab = app;
  }
  const value = await app.invoke(
    cmd,
    args as Record<string, unknown> | Uint8Array,
    headers
  );
  return { value };
};
