/** The part of the SQL plugin's Database these helpers need (lets tests pass a fake). */
export interface SqlExecutor {
  execute(query: string, bindValues?: unknown[]): Promise<unknown>;
}

/** Rows per multi-row INSERT; keeps well under SQLite's bound parameter limit. */
export const INSERT_CHUNK_SIZE = 50;
/** Ids per `IN (...)` list. */
export const ID_CHUNK_SIZE = 500;

/** `$start, $start+1, ...` with `count` entries. */
export function placeholderList(count: number, start = 1): string {
  return Array.from({ length: count }, (_, i) => `$${start + i}`).join(", ");
}

/** `($1, $2), ($3, $4)` for `rows` rows of `columns` values each. */
export function rowPlaceholders(rows: number, columns: number): string {
  return Array.from(
    { length: rows },
    (_, row) => `(${placeholderList(columns, row * columns + 1)})`
  ).join(", ");
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/**
 * Runs one statement per chunk of ids. `buildSql` gets the placeholder list for
 * the chunk; `leading` values are bound before the ids (as `$1..$n`).
 */
export async function executeForIdChunks(
  db: SqlExecutor,
  ids: readonly string[],
  buildSql: (placeholders: string) => string,
  leading: readonly unknown[] = []
): Promise<void> {
  for (const chunk of chunks(ids, ID_CHUNK_SIZE)) {
    await db.execute(
      buildSql(placeholderList(chunk.length, leading.length + 1)),
      [...leading, ...chunk]
    );
  }
}

/** Inserts `rows` into `table` with multi-row VALUES, `INSERT_CHUNK_SIZE` rows at a time. */
export async function insertRows(
  db: SqlExecutor,
  table: string,
  columns: readonly string[],
  rows: readonly unknown[][]
): Promise<void> {
  for (const chunk of chunks(rows, INSERT_CHUNK_SIZE)) {
    await db.execute(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${rowPlaceholders(chunk.length, columns.length)}`,
      chunk.flat()
    );
  }
}
