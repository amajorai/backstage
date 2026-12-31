import { describe, expect, test } from "bun:test";
import { ManualClock } from "@/collab/clock";
import {
  createTeamMemory,
  type License,
  RENEW_BEFORE_MS,
  RETRY_MS,
  type SeatAnswer,
  SeatKeeper,
  type SeatProblem,
  TEAM_MEMORY_MS,
} from "@/collab/gateway";

const LICENSE: License = { licenseKey: "KEY", activationId: "a1" };
const NOW = Date.parse("2026-12-31T10:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

const tick = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const createMemory = () => {
  const items = new Map<string, string>();
  return createTeamMemory(() => ({
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  }));
};

const createKeeper = (license: License | null = LICENSE) => {
  const clock = new ManualClock(NOW);
  const memory = createMemory();
  const calls: Record<string, unknown>[] = [];
  const answers: (SeatProblem | null)[] = [];
  const granted = (): SeatAnswer => ({
    outcome: "granted",
    expiresAt: new Date(clock.now() + DAY_MS).toISOString(),
  });
  const gateway: { answer: () => SeatAnswer } = { answer: granted };
  const keeper = new SeatKeeper({
    calls: {
      invoke: <T>(
        command: string,
        args: Record<string, unknown> | Uint8Array
      ) => {
        calls.push({ command, ...args });
        return Promise.resolve().then(() => gateway.answer() as T);
      },
    },
    hosting: true,
    license: () => license,
    memory,
    onAnswer: (problem) => answers.push(problem),
    clock,
  });
  return { keeper, clock, memory, calls, answers, gateway };
};

describe("seat of this app", () => {
  test("asks with the license and its activation, and renews in time", async () => {
    const { keeper, clock, calls, memory } = createKeeper();
    expect(await keeper.ask()).toBeNull();
    expect(calls).toEqual([
      {
        command: "collab_seat",
        hosting: true,
        licenseKey: "KEY",
        activationId: "a1",
      },
    ]);
    expect(memory.isRecent("a1", clock.now())).toBe(true);
    clock.advance(DAY_MS - RENEW_BEFORE_MS - 1);
    expect(calls).toHaveLength(1);
    clock.advance(1);
    await tick();
    expect(calls).toHaveLength(2);
    expect(clock.pending).toBe(1);
    keeper.stop();
    expect(clock.pending).toBe(0);
  });

  test("without a license nothing is asked", async () => {
    const { keeper, clock, calls } = createKeeper(null);
    expect(await keeper.ask()).toBe("noLicense");
    expect(calls).toEqual([]);
    expect(clock.pending).toBe(0);
  });

  test("a refusal ends the asking and the memory of the Team plan", async () => {
    const { keeper, clock, memory, gateway } = createKeeper();
    await keeper.ask();
    gateway.answer = () => ({ outcome: "refused", reason: "planEnded" });
    expect(await keeper.ask()).toBe("planEnded");
    expect(memory.isRecent("a1", clock.now())).toBe(false);
    expect(clock.pending).toBe(0);
  });

  test("a gateway that does not answer is asked again, told once it matters", async () => {
    const { keeper, clock, answers, calls, gateway, memory } = createKeeper();
    await keeper.ask();
    gateway.answer = () => {
      throw new Error("no such command");
    };
    clock.advance(DAY_MS - RENEW_BEFORE_MS);
    await tick();
    // The seat still runs for two hours.
    expect(answers).toEqual([null, null]);
    const before = calls.length;
    clock.advance(RETRY_MS);
    await tick();
    expect(calls).toHaveLength(before + 1);
    clock.advance(RETRY_MS);
    clock.advance(RENEW_BEFORE_MS);
    await tick();
    clock.advance(RETRY_MS);
    await tick();
    expect(answers.at(-1)).toBe("unreachable");
    expect(memory.isRecent("a1", clock.now())).toBe(true);
    keeper.stop();
  });

  test("an answer that comes after the stop counts for nothing", async () => {
    const { keeper, clock, answers } = createKeeper();
    const asking = keeper.ask();
    keeper.stop();
    await asking;
    expect(answers).toEqual([]);
    expect(clock.pending).toBe(0);
  });
});

describe("memory of the Team plan", () => {
  test("counts for 30 days and for the same activation", () => {
    const memory = createMemory();
    expect(memory.isRecent("a1", NOW)).toBe(false);
    memory.remember("a1", NOW);
    expect(memory.isRecent("a1", NOW + TEAM_MEMORY_MS - 1)).toBe(true);
    expect(memory.isRecent("a1", NOW + TEAM_MEMORY_MS)).toBe(false);
    expect(memory.isRecent("a2", NOW)).toBe(false);
    // A clock that was set back must not make it last for ever.
    expect(memory.isRecent("a1", NOW - 1)).toBe(false);
    memory.forget();
    expect(memory.isRecent("a1", NOW)).toBe(false);
  });

  test("works without storage", () => {
    const memory = createTeamMemory(() => {
      throw new Error("no storage");
    });
    memory.remember("a1", NOW);
    memory.forget();
    expect(memory.isRecent("a1", NOW)).toBe(false);
  });
});
