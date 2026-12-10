import { describe, expect, test } from "bun:test";
import type { CaptureResult } from "posthog-js";
import {
  migratePersistence,
  PERSISTENCE_NAME,
  type RelayEvent,
  relayBeforeSend,
  toRelayEvent,
} from "@/lib/analytics-relay";

const TARGET = `ph_${PERSISTENCE_NAME}`;

/** localStorage with only what the relay reads and writes. */
class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();

  get length(): number {
    return this.items.size;
  }

  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }

  getItem(name: string): string | null {
    return this.items.get(name) ?? null;
  }

  setItem(name: string, value: string): void {
    this.items.set(name, value);
  }

  removeItem(name: string): void {
    this.items.delete(name);
  }

  clear(): void {
    this.items.clear();
  }
}

function capture(extra: Partial<CaptureResult> = {}): CaptureResult {
  return {
    uuid: "0192f1c2-0000-7000-8000-000000000001",
    event: "page_view",
    properties: { distinct_id: "install-1", page: "home" },
    ...extra,
  };
}

describe("analytics relay", () => {
  test("an event keeps only the fields Rust accepts", () => {
    const loose = {
      ...capture(),
      token: "someone-elses-key",
      api_host: "https://evil.example",
    } as CaptureResult;
    expect(toRelayEvent(loose)).toEqual({
      uuid: "0192f1c2-0000-7000-8000-000000000001",
      event: "page_view",
      properties: { distinct_id: "install-1", page: "home" },
    });
  });

  test("person properties and the timestamp are passed on", () => {
    const event = toRelayEvent(
      capture({
        $set: { plan: "pro" },
        $set_once: { first_seen: "2.0.11" },
        timestamp: new Date("2026-12-10T08:00:00.000Z"),
      })
    );
    expect(event.$set).toEqual({ plan: "pro" });
    expect(event.$set_once).toEqual({ first_seen: "2.0.11" });
    expect(event.timestamp).toBe("2026-12-10T08:00:00.000Z");
  });

  test("before_send hands every event to Rust and lets posthog-js send none", () => {
    const sent: RelayEvent[] = [];
    const beforeSend = relayBeforeSend((event) => {
      sent.push(event);
      return Promise.resolve();
    });
    expect(beforeSend(capture())).toBeNull();
    expect(beforeSend(null)).toBeNull();
    expect(sent.map((event) => event.event)).toEqual(["page_view"]);
  });

  test("a failed send is swallowed", async () => {
    const beforeSend = relayBeforeSend(() =>
      Promise.reject(new Error("telemetry:network"))
    );
    expect(beforeSend(capture())).toBeNull();
    await Promise.resolve();
  });

  test("the distinct id of an older install moves to the new name", () => {
    const storage = new MemoryStorage();
    storage.setItem("theme", "dark");
    storage.setItem("ph_phc_abc123_posthog", '{"distinct_id":"install-1"}');
    migratePersistence(storage);
    expect(storage.getItem(TARGET)).toBe('{"distinct_id":"install-1"}');
  });

  test("state under the new name is never overwritten", () => {
    const storage = new MemoryStorage();
    storage.setItem(TARGET, '{"distinct_id":"install-2"}');
    storage.setItem("ph_phc_abc123_posthog", '{"distinct_id":"install-1"}');
    migratePersistence(storage);
    expect(storage.getItem(TARGET)).toBe('{"distinct_id":"install-2"}');
  });

  test("a fresh install gets no state", () => {
    const storage = new MemoryStorage();
    storage.setItem("ph_other_thing", "x");
    migratePersistence(storage);
    expect(storage.getItem(TARGET)).toBeNull();
  });
});
