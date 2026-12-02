import { describe, expect, test } from "bun:test";
import {
  executeForIdChunks,
  ID_CHUNK_SIZE,
  INSERT_CHUNK_SIZE,
  insertRows,
  placeholderList,
  rowPlaceholders,
  type SqlExecutor,
} from "@/lib/sql-batch";

function recorder() {
  const calls: { query: string; values: unknown[] }[] = [];
  const db: SqlExecutor = {
    execute: async (query, values = []) => {
      calls.push({ query, values });
    },
  };
  return { calls, db };
}

describe("placeholders", () => {
  test("placeholderList numbers from the start index", () => {
    expect(placeholderList(3)).toBe("$1, $2, $3");
    expect(placeholderList(2, 2)).toBe("$2, $3");
    expect(placeholderList(0)).toBe("");
  });

  test("rowPlaceholders numbers across rows", () => {
    expect(rowPlaceholders(2, 3)).toBe("($1, $2, $3), ($4, $5, $6)");
  });
});

describe("executeForIdChunks", () => {
  test("binds leading values before the ids", async () => {
    const { calls, db } = recorder();
    await executeForIdChunks(
      db,
      ["a", "b"],
      (list) => `UPDATE t SET f = $1 WHERE id IN (${list})`,
      ["folder"]
    );
    expect(calls).toEqual([
      {
        query: "UPDATE t SET f = $1 WHERE id IN ($2, $3)",
        values: ["folder", "a", "b"],
      },
    ]);
  });

  test("splits long id lists into chunks", async () => {
    const { calls, db } = recorder();
    const ids = Array.from({ length: ID_CHUNK_SIZE + 1 }, (_, i) => `id${i}`);
    await executeForIdChunks(db, ids, (list) => `DELETE ${list}`);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual({
      query: "DELETE $1",
      values: [`id${ID_CHUNK_SIZE}`],
    });
  });

  test("runs nothing for no ids", async () => {
    const { calls, db } = recorder();
    await executeForIdChunks(db, [], (list) => list);
    expect(calls).toHaveLength(0);
  });
});

describe("insertRows", () => {
  test("writes one multi-row insert per chunk", async () => {
    const { calls, db } = recorder();
    const rows = Array.from({ length: INSERT_CHUNK_SIZE + 1 }, (_, i) => [
      `id${i}`,
      i,
    ]);
    await insertRows(db, "trash", ["id", "n"], rows);
    expect(calls).toHaveLength(2);
    expect(calls[0].values).toHaveLength(INSERT_CHUNK_SIZE * 2);
    expect(calls[1]).toEqual({
      query: "INSERT INTO trash (id, n) VALUES ($1, $2)",
      values: [`id${INSERT_CHUNK_SIZE}`, INSERT_CHUNK_SIZE],
    });
  });
});
