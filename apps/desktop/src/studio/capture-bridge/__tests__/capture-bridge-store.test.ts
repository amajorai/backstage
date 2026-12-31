import { expect, test } from "bun:test";
import {
  lossNeedsToolbar,
  useCaptureBridgeStore,
} from "@/studio/capture-bridge/capture-bridge-store";
import type { RecorderStatus } from "@/studio/stores/recorder-store/types";

test("a lost capture brings the toolbar up only when nothing shows it", () => {
  const away = useCaptureBridgeStore.getInitialState();
  const shown = {
    ...away,
    hudVisible: true,
    presentation: "toolbar",
  } as const;
  const status: RecorderStatus = {
    phase: "paused",
    elapsedMs: 0,
    droppedFrames: 0,
  };
  const byUser = { phase: "paused", status } as const;
  const lost = {
    phase: "paused",
    status: { ...status, captureLost: "The display is gone." },
  } as const;
  expect(lossNeedsToolbar(lost, away, false)).toBe(true);
  expect(lossNeedsToolbar(lost, away, true)).toBe(false);
  expect(lossNeedsToolbar(lost, shown, false)).toBe(false);
  expect(lossNeedsToolbar(byUser, away, false)).toBe(false);
});
