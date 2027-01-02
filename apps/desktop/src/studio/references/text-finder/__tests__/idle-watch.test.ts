import { describe, expect, test } from "bun:test";
import { createIdleWatch } from "@/studio/references/text-finder/idle-watch";

const AFTER_MS = 20;

const wait = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, AFTER_MS * 10);
  });

const watchCalls = () => {
  const calls = { count: 0 };
  const watch = createIdleWatch(() => {
    calls.count += 1;
  }, AFTER_MS);
  return { calls, watch };
};

describe("watching for idle time", () => {
  test("calls once after the last job", async () => {
    const { calls, watch } = watchCalls();
    watch.enter();
    watch.leave();
    expect(calls.count).toBe(0);
    await wait();
    expect(calls.count).toBe(1);
  });

  test("not while another job is open", async () => {
    const { calls, watch } = watchCalls();
    watch.enter();
    watch.enter();
    watch.leave();
    await wait();
    expect(calls.count).toBe(0);
  });

  test("not when a new job starts in time", async () => {
    const { calls, watch } = watchCalls();
    watch.enter();
    watch.leave();
    watch.enter();
    await wait();
    expect(calls.count).toBe(0);
  });
});
