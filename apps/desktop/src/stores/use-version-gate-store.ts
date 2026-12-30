import { create } from "zustand";

/**
 * Whether the running version was released after the license's update window
 * closed. Such a version is not blocked: it works like the free version, so
 * its exports carry the watermark until the user renews or reinstalls the
 * version the license covers. `dismissed` hides the notice that says so.
 */
interface VersionGateStore {
  uncovered: boolean;
  dismissed: boolean;
  runningVersion: string;
  entitledVersion: string;
  setGate: (running: string, entitled: string) => void;
  clearGate: () => void;
  dismiss: () => void;
  /** Shows the notice again after it was dismissed. */
  reopen: () => void;
}

export const useVersionGateStore = create<VersionGateStore>()((set) => ({
  uncovered: false,
  dismissed: false,
  runningVersion: "",
  entitledVersion: "",
  setGate: (running, entitled) =>
    set({
      uncovered: true,
      dismissed: false,
      runningVersion: running,
      entitledVersion: entitled,
    }),
  clearGate: () => set({ uncovered: false, dismissed: false }),
  dismiss: () => set({ dismissed: true }),
  reopen: () => set({ dismissed: false }),
}));
