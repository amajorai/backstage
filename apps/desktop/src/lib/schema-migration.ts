type MigrationFn = (data: Record<string, unknown>) => Record<string, unknown>;

export function migrate<T>(
  raw: unknown,
  migrations: Record<number, MigrationFn>,
  currentVersion: number
): T {
  let current =
    raw != null && typeof raw === "object"
      ? (raw as Record<string, unknown>)
      : ({} as Record<string, unknown>);

  if (typeof current.schemaVersion !== "number") {
    current = { ...current, schemaVersion: 0 };
  }

  let version = current.schemaVersion as number;
  while (version < currentVersion) {
    const fn = migrations[version];
    if (!fn) {
      break;
    }
    current = fn(current);
    const next = current.schemaVersion as number;
    // A step that does not raise the version would loop forever (a frozen
    // app on load); stop there like a missing step does.
    if (!(next > version)) {
      break;
    }
    version = next;
  }

  return current as T;
}
