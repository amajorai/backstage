import { describe, expect, test } from "bun:test";
import {
  chosenDisplayId,
  DEVICE_DEFAULT,
  DEVICE_OFF,
  deviceFromSelectValue,
  deviceSelectValue,
  displayChoiceLabel,
  displayLabel,
  fileNameOf,
  hudElapsedMs,
  hudViewOf,
  modeOfTarget,
} from "@/capture/hud/hud-model";
import type { CaptureDisplay } from "@/studio/lib/native";

const displays: CaptureDisplay[] = [
  {
    id: "left",
    name: "Left",
    x: -1920,
    y: 0,
    width: 1920,
    height: 1080,
    scaleFactor: 1,
    isPrimary: false,
  },
  {
    id: "main",
    name: "Main",
    x: 0,
    y: 0,
    width: 2560,
    height: 1440,
    scaleFactor: 1.25,
    isPrimary: true,
  },
];

describe("hudViewOf", () => {
  test("each recorder phase has its toolbar face", () => {
    expect(hudViewOf("idle")).toBe("idle");
    expect(hudViewOf("setup")).toBe("idle");
    expect(hudViewOf("error")).toBe("idle");
    expect(hudViewOf("countdown")).toBe("countdown");
    expect(hudViewOf("recording")).toBe("live");
    expect(hudViewOf("paused")).toBe("live");
    expect(hudViewOf("finishing")).toBe("finishing");
  });
});

describe("displayChoiceLabel", () => {
  test("names the chosen display", () => {
    expect(
      displayChoiceLabel(displays, {
        chosen: "left",
        unplugged: false,
        current: "left",
      })
    ).toBe("Display 1");
  });

  test("says that the pointer decides without a usable choice", () => {
    expect(displayChoiceLabel(displays, null)).toBe("Under the pointer");
    expect(
      displayChoiceLabel(displays, {
        chosen: "gone",
        unplugged: true,
        current: "main",
      })
    ).toBe("Under the pointer");
  });
});

describe("hudElapsedMs", () => {
  const elapsed = {
    statusElapsedMs: 10_000,
    receivedAtMs: 1000,
    running: true,
    headMs: 3000,
  };

  test("runs on from the last status while recording, minus the head", () => {
    expect(hudElapsedMs(elapsed, 1400)).toBe(7400);
  });

  test("stands still while paused", () => {
    expect(hudElapsedMs({ ...elapsed, running: false }, 5000)).toBe(7000);
  });
});

describe("targets and displays", () => {
  test("the mode of a target", () => {
    expect(modeOfTarget({ kind: "display", displayId: "main" })).toBe(
      "display"
    );
    expect(modeOfTarget({ kind: "window", windowId: "w" })).toBe("window");
    expect(
      modeOfTarget({
        kind: "region",
        displayId: "main",
        rect: { x: 0, y: 0, width: 64, height: 64 },
      })
    ).toBe("area");
  });

  test("the chosen display, else the primary one, else none", () => {
    expect(
      chosenDisplayId(displays, { kind: "display", displayId: "left" })
    ).toBe("left");
    expect(
      chosenDisplayId(displays, { kind: "display", displayId: "gone" })
    ).toBe("main");
    expect(chosenDisplayId(displays, { kind: "window", windowId: "w" })).toBe(
      "main"
    );
    expect(chosenDisplayId([], null)).toBeNull();
  });

  test("display labels", () => {
    expect(displayLabel(displays[0] as CaptureDisplay, 0)).toBe(
      "Display 1, 1920 × 1080"
    );
    expect(displayLabel(displays[1] as CaptureDisplay, 1)).toBe(
      "Main display, 2560 × 1440"
    );
  });
});

describe("device pickers", () => {
  test("off and the system default have their own values", () => {
    expect(deviceSelectValue(null)).toBe(DEVICE_OFF);
    expect(deviceSelectValue("")).toBe(DEVICE_DEFAULT);
    expect(deviceSelectValue("abc")).toBe("abc");
    expect(deviceFromSelectValue(DEVICE_OFF)).toBeNull();
    expect(deviceFromSelectValue(DEVICE_DEFAULT)).toBe("");
    expect(deviceFromSelectValue("abc")).toBe("abc");
  });
});

test("fileNameOf takes the last part of a path on any system", () => {
  expect(
    fileNameOf("C:\\Users\\me\\Pictures\\Backstage\\Backstage Screenshot.png")
  ).toBe("Backstage Screenshot.png");
  expect(fileNameOf("/home/me/Pictures/Backstage/a.png")).toBe("a.png");
});
