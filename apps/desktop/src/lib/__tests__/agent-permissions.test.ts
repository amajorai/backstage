import { describe, expect, test } from "bun:test";
import {
  describeCaller,
  dropPermission,
  enqueuePermission,
  type PermissionRequest,
  POLICY_CLASSES,
  POLICY_MODE_LABELS,
} from "@/lib/agent-permissions";

const request = (requestId: string): PermissionRequest => ({
  requestId,
  caller: "external",
  tool: "backstage_remove_layer",
  title: "Remove layer",
  risk: "destructive",
  capture: false,
  share: false,
  summary: "{}",
  allowAlways: true,
  expiresInSecs: 120,
});

describe("agent permissions", () => {
  test("a capture can be asked or refused, never allowed without asking", () => {
    const capture = POLICY_CLASSES.find((info) => info.id === "capture");
    expect(capture?.modes).toEqual(["ask", "deny"]);
    for (const info of POLICY_CLASSES) {
      for (const mode of info.modes) {
        expect(POLICY_MODE_LABELS[mode].length).toBeGreaterThan(0);
      }
    }
  });

  test("the queue holds each prompt once and drops answered ones", () => {
    let queue: PermissionRequest[] = [];
    queue = enqueuePermission(queue, request("perm_1"));
    queue = enqueuePermission(queue, request("perm_2"));
    queue = enqueuePermission(queue, request("perm_1"));
    expect(queue.map((item) => item.requestId)).toEqual(["perm_1", "perm_2"]);
    queue = dropPermission(queue, "perm_1");
    expect(queue.map((item) => item.requestId)).toEqual(["perm_2"]);
    expect(dropPermission(queue, "unknown").length).toBe(1);
  });

  test("the prompt names who is asking", () => {
    expect(describeCaller("external")).toContain("outside");
    expect(describeCaller("in-app")).toContain("inside");
  });
});
