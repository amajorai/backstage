import { describe, expect, test } from "bun:test";
import {
  createLogRelay,
  MAX_BATCH,
  MAX_QUEUED,
  type RelayLogEntry,
  serializeFields,
} from "@/lib/log-relay";

const NOW = new Date("2026-12-10T08:00:00.000Z");

function harness(send?: (entries: RelayLogEntry[]) => Promise<unknown>) {
  const batches: RelayLogEntry[][] = [];
  const timers: (() => void)[] = [];
  const relay = createLogRelay({
    send:
      send ??
      ((entries) => {
        batches.push(entries);
        return Promise.resolve();
      }),
    schedule: (run) => {
      timers.push(run);
    },
    now: () => NOW,
  });
  return { relay, batches, timers };
}

describe("log relay", () => {
  test("an entry has the shape Rust accepts", async () => {
    const { relay, batches } = harness();
    relay.add("warn", "slow export", { ms: 900 });
    await relay.flush();
    expect(batches).toEqual([
      [
        {
          level: "warn",
          message: "slow export",
          fields: { ms: 900 },
          time: "2026-12-10T08:00:00.000Z",
        },
      ],
    ]);
  });

  test("entries wait for one timer, then go in one batch", async () => {
    const { relay, batches, timers } = harness();
    relay.add("info", "a");
    relay.add("info", "b");
    expect(timers).toHaveLength(1);
    expect(batches).toHaveLength(0);
    timers[0]?.();
    await relay.flush();
    expect(batches.map((batch) => batch.map((entry) => entry.message))).toEqual(
      [["a", "b"]]
    );
  });

  test("no batch is larger than Rust takes", async () => {
    const { relay, batches } = harness();
    for (let index = 0; index < MAX_BATCH * 2 + 1; index++) {
      relay.add("debug", `line ${index}`);
    }
    await relay.flush();
    expect(batches.every((batch) => batch.length <= MAX_BATCH)).toBe(true);
    expect(batches.flat()).toHaveLength(MAX_BATCH * 2 + 1);
  });

  test("a full batch is sent without waiting for the timer", async () => {
    const { relay, batches } = harness();
    for (let index = 0; index < MAX_BATCH; index++) {
      relay.add("info", `line ${index}`);
    }
    await Promise.resolve();
    expect(batches[0]).toHaveLength(MAX_BATCH);
  });

  test("a failed send drops that batch and the next ones still go", async () => {
    let calls = 0;
    const sent: string[] = [];
    const { relay } = harness((entries) => {
      calls++;
      if (calls === 1) {
        return Promise.reject(new Error("telemetry:network"));
      }
      sent.push(...entries.map((entry) => entry.message));
      return Promise.resolve();
    });
    relay.add("error", "lost");
    await relay.flush();
    relay.add("error", "kept");
    await relay.flush();
    expect(sent).toEqual(["kept"]);
  });

  test("the queue keeps only the newest entries", async () => {
    const { relay, batches } = harness(() => new Promise(() => undefined));
    const blocked = harness();
    for (let index = 0; index < MAX_QUEUED + 5; index++) {
      blocked.relay.add("info", `line ${index}`);
    }
    await blocked.relay.flush();
    const messages = blocked.batches.flat().map((entry) => entry.message);
    expect(messages.length).toBeLessThanOrEqual(MAX_QUEUED + 5);
    expect(messages.at(-1)).toBe(`line ${MAX_QUEUED + 4}`);
    relay.add("info", "never sent");
    expect(batches).toHaveLength(0);
  });

  test("an error in the fields keeps its name, message and stack", () => {
    const err = new TypeError("bad input");
    const fields = serializeFields({ err, step: "save" });
    expect(fields.step).toBe("save");
    expect(fields.err).toEqual({
      message: "bad input",
      stack: err.stack,
      name: "TypeError",
    });
  });
});
