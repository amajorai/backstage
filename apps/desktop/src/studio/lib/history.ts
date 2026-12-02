// Undo history for the video editor (generic, framework-free).
//
// One entry per user action. A drag (trim handle, slider, zoom segment) sends
// many updates; wrapping it in `begin()` / `end(label)` turns all of them into
// exactly ONE entry, and into none when the value ended where it started.
// (The image editor pushes at drag start and again at drag end, so one resize
// needs two undos. This history does not do that.)

/** Entries kept before the oldest is dropped. */
export const DEFAULT_HISTORY_LIMIT = 200;

export interface HistoryEntry<T> {
  /** The state to go back to (for undo) or forward to (for redo). */
  state: T;
  /** What the change did, e.g. "Split clip". */
  label: string;
}

export interface HistoryOptions<T> {
  limit?: number;
  isEqual?: (a: T, b: T) => boolean;
}

/**
 * Structural equality for plain JSON-like data (objects, arrays, numbers,
 * strings, booleans, null). Keys whose value is `undefined` count as absent.
 */
export const deepEqual = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) {
    return true;
  }
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return false;
    }
    for (const [index, item] of a.entries()) {
      if (!deepEqual(item, b[index])) {
        return false;
      }
    }
    return true;
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (!deepEqual(left[key], right[key])) {
      return false;
    }
  }
  return true;
};

export class UndoHistory<T> {
  private past: HistoryEntry<T>[] = [];
  private future: HistoryEntry<T>[] = [];
  private current: T;
  private transactionBase: T | null = null;
  private transactionDepth = 0;
  private readonly limit: number;
  private readonly isEqual: (a: T, b: T) => boolean;

  constructor(initial: T, options: HistoryOptions<T> = {}) {
    this.current = initial;
    this.limit = Math.max(1, options.limit ?? DEFAULT_HISTORY_LIMIT);
    this.isEqual = options.isEqual ?? deepEqual;
  }

  get present(): T {
    return this.current;
  }

  get canUndo(): boolean {
    return this.transactionDepth === 0 && this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.transactionDepth === 0 && this.future.length > 0;
  }

  get undoLabel(): string | null {
    return this.past.at(-1)?.label ?? null;
  }

  get redoLabel(): string | null {
    return this.future.at(-1)?.label ?? null;
  }

  get inTransaction(): boolean {
    return this.transactionDepth > 0;
  }

  /**
   * Sets a new present. Outside a transaction this adds one entry (none when
   * `next` equals the present) and clears redo. Inside a transaction it only
   * moves the present; `end()` decides about the entry.
   * Returns true when the present changed.
   */
  commit(next: T, label: string): boolean {
    if (this.isEqual(next, this.current)) {
      return false;
    }
    if (this.transactionDepth > 0) {
      this.current = next;
      return true;
    }
    this.push({ state: this.current, label });
    this.current = next;
    return true;
  }

  /** Opens a transaction. Nested calls are counted; only the outermost counts. */
  begin(): void {
    if (this.transactionDepth === 0) {
      this.transactionBase = this.current;
    }
    this.transactionDepth += 1;
  }

  /**
   * Closes a transaction. The outermost `end` adds ONE entry when the present
   * differs from where the transaction began, and none otherwise.
   * Returns true when an entry was added.
   */
  end(label: string): boolean {
    if (this.transactionDepth === 0) {
      return false;
    }
    this.transactionDepth -= 1;
    if (this.transactionDepth > 0) {
      return false;
    }
    const base = this.transactionBase as T;
    this.transactionBase = null;
    if (this.isEqual(base, this.current)) {
      return false;
    }
    this.push({ state: base, label });
    return true;
  }

  /** Abandons the open transaction and goes back to where it began. */
  cancel(): T {
    if (this.transactionDepth > 0) {
      this.current = this.transactionBase as T;
      this.transactionBase = null;
      this.transactionDepth = 0;
    }
    return this.current;
  }

  /** Steps back. Returns the new present, or null when there is nothing to undo. */
  undo(): T | null {
    if (!this.canUndo) {
      return null;
    }
    const entry = this.past.pop() as HistoryEntry<T>;
    this.future.push({ state: this.current, label: entry.label });
    this.current = entry.state;
    return this.current;
  }

  /** Steps forward. Returns the new present, or null when there is nothing to redo. */
  redo(): T | null {
    if (!this.canRedo) {
      return null;
    }
    const entry = this.future.pop() as HistoryEntry<T>;
    this.past.push({ state: this.current, label: entry.label });
    this.current = entry.state;
    return this.current;
  }

  /** Forgets every entry and starts again from `state`. */
  reset(state: T): void {
    this.past = [];
    this.future = [];
    this.current = state;
    this.transactionBase = null;
    this.transactionDepth = 0;
  }

  private push(entry: HistoryEntry<T>): void {
    this.past.push(entry);
    if (this.past.length > this.limit) {
      this.past.splice(0, this.past.length - this.limit);
    }
    this.future = [];
  }
}
