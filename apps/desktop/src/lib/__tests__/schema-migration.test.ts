import { describe, expect, test } from "bun:test";
import { migrate } from "@/lib/schema-migration";

type Data = Record<string, unknown>;

// The real v0 -> v1 step every persisted file in the app uses today
// (thumbnail layers, recovery, AI project graph): stamp the version only.
const stampV1 = { 0: (d: Data) => ({ ...d, schemaVersion: 1 }) };

describe("migrate", () => {
  test("a v0 file without schemaVersion is stamped and keeps every field", () => {
    const raw = { layers: [{ id: "a" }], savedAt: 5, extra: { deep: true } };
    expect(migrate<Data>(raw, stampV1, 1)).toEqual({
      layers: [{ id: "a" }],
      savedAt: 5,
      extra: { deep: true },
      schemaVersion: 1,
    });
  });

  test("does not mutate the object it was given", () => {
    const raw: Data = { layers: [] };
    migrate<Data>(raw, stampV1, 1);
    expect(raw).toEqual({ layers: [] });
  });

  test("runs the steps in order from the stored version", () => {
    const order: number[] = [];
    const steps = {
      0: (d: Data) => {
        order.push(0);
        return { ...d, schemaVersion: 1, a: 1 };
      },
      1: (d: Data) => {
        order.push(1);
        return { ...d, schemaVersion: 2, b: (d.a as number) + 1 };
      },
      2: (d: Data) => {
        order.push(2);
        return { ...d, schemaVersion: 3, c: (d.b as number) + 1 };
      },
    };
    expect(migrate<Data>({ schemaVersion: 1, a: 10 }, steps, 3)).toEqual({
      schemaVersion: 3,
      a: 10,
      b: 11,
      c: 12,
    });
    expect(order).toEqual([1, 2]);
  });

  test("a current file passes through unchanged", () => {
    const raw = { schemaVersion: 1, layers: [1, 2] };
    expect(migrate<Data>(raw, stampV1, 1)).toBe(raw);
  });

  test("a file from a newer app version is not downgraded", () => {
    const raw = { schemaVersion: 4, future: "field" };
    expect(migrate<Data>(raw, stampV1, 1)).toEqual(raw);
  });

  test("null and primitives become an empty v0 object", () => {
    expect(migrate<Data>(null, {}, 1)).toEqual({ schemaVersion: 0 });
    expect(migrate<Data>("text", {}, 1)).toEqual({ schemaVersion: 0 });
    expect(migrate<Data>(42, stampV1, 1)).toEqual({ schemaVersion: 1 });
  });

  test("a non-numeric schemaVersion is treated as v0, not trusted", () => {
    expect(migrate<Data>({ schemaVersion: "1", x: 1 }, stampV1, 1)).toEqual({
      schemaVersion: 1,
      x: 1,
    });
  });

  test("stops at a missing step and returns what it has", () => {
    const steps = { 0: (d: Data) => ({ ...d, schemaVersion: 1 }) };
    expect(migrate<Data>({ x: 1 }, steps, 3)).toEqual({
      x: 1,
      schemaVersion: 1,
    });
  });

  test("a step that forgets to raise the version stops instead of looping", () => {
    let calls = 0;
    const broken = {
      0: (d: Data) => {
        calls++;
        if (calls > 3) {
          throw new Error("migrate looped");
        }
        return { ...d, touched: true };
      },
    };
    expect(migrate<Data>({ x: 1 }, broken, 1)).toEqual({
      x: 1,
      schemaVersion: 0,
      touched: true,
    });
    expect(calls).toBe(1);
  });
});
