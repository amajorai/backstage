import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CaptureLostNotice } from "@/studio/recorder/capture-lost-notice";
import type { RecorderState } from "@/studio/stores/recorder-store/types";

const LOST = "The screen capture stopped on its own.";

const notice = (phase: RecorderState["phase"], captureLost?: string): string =>
  renderToStaticMarkup(
    <CaptureLostNotice
      floating={true}
      phase={phase}
      status={{ phase: "paused", elapsedMs: 0, droppedFrames: 0, captureLost }}
    />
  );

describe("CaptureLostNotice", () => {
  test("a lost screen capture is said in words", () => {
    const html = notice("paused", LOST);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Capture stopped");
    expect(html).toContain(LOST);
  });

  test("a pause of the user says nothing", () => {
    expect(notice("paused")).toBe("");
  });

  test("a take that records or saves shows no old loss", () => {
    expect(notice("recording", LOST)).toBe("");
    expect(notice("finishing", LOST)).toBe("");
  });
});
