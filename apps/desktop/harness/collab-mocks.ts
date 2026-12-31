// Editing together in the browser harness: pages of one browser are the
// apps, joined by a BroadcastChannel in place of the network. Start the
// harness with VITE_BACKSTAGE_COLLAB=1 to get the button.
//
// Every page has a license with a Team seat. `window.__harness.collab` plays
// everything else: no license, a gateway that says no or nothing, a seat that
// ends, a connection that breaks.
import { FakeIroh, type FakeWire, grantedSeat } from "../src/collab/fake-iroh";
import type { SeatAnswer } from "../src/collab/gateway";

/** What the gateway says from now on: the seat, a reason, or no answer. */
type GatewayMood =
  | "granted"
  | "unreachable"
  | Extract<SeatAnswer, { outcome: "refused" }>["reason"];

export interface CollabHarness {
  /** Breaks and mends the connection of a guest. */
  cut: () => void;
  reconnect: () => void;
  /** Ends the seat of a guest during the session. */
  endSeat: () => void;
  gateway: (mood: GatewayMood) => void;
  license: (present: boolean) => Promise<void>;
}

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

const ownApp = (): FakeIroh => {
  app ??= new FakeIroh(createWire());
  return app;
};

const answerOf = (mood: GatewayMood): SeatAnswer => {
  if (mood === "granted") {
    return grantedSeat();
  }
  return mood === "unreachable"
    ? { outcome: "unreachable" }
    : { outcome: "refused", reason: mood };
};

const setLicense = async (present: boolean): Promise<void> => {
  // Loaded late: the mocks have to be there before any store of the app.
  const { useLicenseStore } = await import("../src/stores/use-license-store");
  useLicenseStore.setState(
    present
      ? {
          isValidated: true,
          licenseKey: "HARNESS-TEAM",
          validatedData: {
            id: "harness",
            key: "HARNESS-TEAM",
            displayKey: "****-TEAM",
            status: "granted",
            customerId: "harness",
            expiresAt: null,
            usage: 0,
            limitUsage: null,
            activationId: "harness-activation",
            validatedAt: Date.now(),
          },
        }
      : { isValidated: false, licenseKey: null, validatedData: null }
  );
};

export const installCollabMocks = (): CollabHarness => {
  if (import.meta.env.VITE_BACKSTAGE_COLLAB === "1") {
    setLicense(true).catch(() => undefined);
  }
  return {
    cut: () => ownApp().cut(),
    reconnect: () => ownApp().reconnect(),
    endSeat: () => ownApp().endSeat(),
    gateway: (mood) => {
      ownApp().gateway = () => answerOf(mood);
    },
    license: setLicense,
  };
};

/** Answers the `collab_` commands; undefined for every other one. */
export const collabCommand = async (
  cmd: string,
  args: unknown,
  headers?: Record<string, string>
): Promise<{ value: unknown } | undefined> => {
  if (!cmd.startsWith("collab_")) {
    return undefined;
  }
  const value = await ownApp().invoke(
    cmd,
    args as Record<string, unknown> | Uint8Array,
    headers
  );
  return { value };
};
