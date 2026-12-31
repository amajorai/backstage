import { expect, test } from "bun:test";
import {
  setup,
  status,
} from "@/studio/stores/__tests__/recorder-store-fixtures";
import type { RecorderStatus } from "@/studio/stores/recorder-store/types";

test("a lost screen capture pauses the take, keeps it and says why", async () => {
  const t = setup();
  await t.state().connect();
  await t.startTake();
  const lost: RecorderStatus = {
    ...status("paused"),
    captureLost: "The display is gone.",
  };
  t.emit(lost);
  expect(t.state().phase).toBe("paused");
  expect(t.state().status?.captureLost).toBe("The display is gone.");
  expect(t.log).not.toContain("cancelRecording");
  // Recording again takes the reason away; so does the end of the take.
  await t.state().resume();
  expect(t.state().status?.captureLost).toBeUndefined();
  t.emit(lost);
  expect((await t.state().stop())?.projectId).toBe("p1");
  expect(t.state().status).toBeNull();
});
