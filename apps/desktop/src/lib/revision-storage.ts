import { appDataDir, join } from "@tauri-apps/api/path";
import {
  exists,
  size as fsSize,
  readFile,
  remove,
} from "@tauri-apps/plugin-fs";
import { ensureDir, writeFileWhole } from "@/lib/fs-utils";
import { logger } from "@/lib/logger";
import { migrate } from "@/lib/schema-migration";
import type { Page } from "@/stores/use-editor-store";

const RECOVERY_DIR = "recovery";
const REVISIONS_DIR = "revisions";
const RECOVERY_SCHEMA_VERSION = 1;
const REVISION_SCHEMA_VERSION = 1;

/** The pages of a project and the canvas size they were made on. */
export interface SizedPages {
  canvasHeight: number;
  canvasWidth: number;
  pages: Page[];
}

/** What a file holds: one from 2.0.25 or older has no canvas size. */
export type StoredPages = Pick<SizedPages, "pages"> & Partial<SizedPages>;

// The canvas size came after 2.0.25, without a new schema version: an older
// app reads the pages and passes over the size.
interface RecoveryFileV1 extends StoredPages {
  savedAt: number;
  schemaVersion: 1;
}

interface RevisionFileV1 extends StoredPages {
  schemaVersion: 1;
}

const isLength = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

/** The pages, and their canvas size when the file has a usable one. */
const storedPages = ({
  canvasHeight,
  canvasWidth,
  pages,
}: StoredPages): StoredPages =>
  isLength(canvasWidth) && isLength(canvasHeight)
    ? { canvasHeight, canvasWidth, pages }
    : { pages };

const recoveryMigrations = {
  // v0 had no schemaVersion field — same shape, just add the version stamp
  0: (d: Record<string, unknown>) => ({ ...d, schemaVersion: 1 }),
} as const;

async function getRecoveryDir(): Promise<string> {
  const appData = await appDataDir();
  return join(appData, RECOVERY_DIR);
}

async function getRevisionsBaseDir(): Promise<string> {
  const appData = await appDataDir();
  return join(appData, REVISIONS_DIR);
}

export async function saveRecovery(
  projectId: string,
  { canvasHeight, canvasWidth, pages }: SizedPages
): Promise<void> {
  // Now, not after the waits below: the copy is never newer than its pages
  const savedAt = Date.now();
  try {
    const dir = await getRecoveryDir();
    await ensureDir(dir);
    const filePath = await join(dir, `${projectId}.json`);
    const data: RecoveryFileV1 = {
      schemaVersion: RECOVERY_SCHEMA_VERSION,
      savedAt,
      canvasWidth,
      canvasHeight,
      pages,
    };
    await writeFileWhole(
      filePath,
      new TextEncoder().encode(JSON.stringify(data))
    );
  } catch (error) {
    logger.error({ err: error }, "[Recovery] Failed to save");
  }
}

export async function loadRecovery(
  projectId: string
): Promise<(StoredPages & { savedAt: number }) | null> {
  try {
    const dir = await getRecoveryDir();
    const filePath = await join(dir, `${projectId}.json`);
    if (!(await exists(filePath))) {
      return null;
    }
    const bytes = await readFile(filePath);
    const raw = JSON.parse(new TextDecoder().decode(bytes));
    const data = migrate<RecoveryFileV1>(
      raw,
      recoveryMigrations,
      RECOVERY_SCHEMA_VERSION
    );
    return { savedAt: data.savedAt, ...storedPages(data) };
  } catch (error) {
    logger.error({ err: error }, "[Recovery] Failed to load");
    return null;
  }
}

export async function deleteRecovery(projectId: string): Promise<void> {
  try {
    const dir = await getRecoveryDir();
    const filePath = await join(dir, `${projectId}.json`);
    if (await exists(filePath)) {
      await remove(filePath);
    }
  } catch (error) {
    logger.error({ err: error }, "[Recovery] Failed to delete");
  }
}

export async function saveRevisionData(
  projectId: string,
  revId: string,
  { canvasHeight, canvasWidth, pages }: SizedPages
): Promise<void> {
  const base = await getRevisionsBaseDir();
  const projectDir = await join(base, projectId);
  await ensureDir(projectDir);
  const filePath = await join(projectDir, `${revId}.json`);
  const data: RevisionFileV1 = {
    schemaVersion: REVISION_SCHEMA_VERSION,
    canvasWidth,
    canvasHeight,
    pages,
  };
  await writeFileWhole(
    filePath,
    new TextEncoder().encode(JSON.stringify(data))
  );
}

export async function loadRevisionData(
  projectId: string,
  revId: string
): Promise<StoredPages | null> {
  try {
    const base = await getRevisionsBaseDir();
    const filePath = await join(base, projectId, `${revId}.json`);
    if (!(await exists(filePath))) {
      return null;
    }
    const bytes = await readFile(filePath);
    const raw = JSON.parse(new TextDecoder().decode(bytes));
    // v0 wrote a bare Page[] array — handle gracefully
    if (Array.isArray(raw)) {
      return { pages: raw as Page[] };
    }
    const data = migrate<RevisionFileV1>(raw, {}, REVISION_SCHEMA_VERSION);
    return storedPages(data);
  } catch (error) {
    logger.error({ err: error }, "[Revisions] Failed to load revision data");
    return null;
  }
}

/** Whether the revision is still on the disk. Yes when that cannot be read. */
export async function revisionDataExists(
  projectId: string,
  revId: string
): Promise<boolean> {
  try {
    const base = await getRevisionsBaseDir();
    return await exists(await join(base, projectId, `${revId}.json`));
  } catch {
    return true;
  }
}

// The deletions below throw when files are left, so the caller can say so.

export async function deleteRevisionData(
  projectId: string,
  revId: string
): Promise<void> {
  const base = await getRevisionsBaseDir();
  const filePath = await join(base, projectId, `${revId}.json`);
  if (await exists(filePath)) {
    await remove(filePath);
  }
}

export async function deleteAllProjectRevisionData(
  projectId: string
): Promise<void> {
  const base = await getRevisionsBaseDir();
  const projectDir = await join(base, projectId);
  if (await exists(projectDir)) {
    await remove(projectDir, { recursive: true });
  }
}

export async function deleteAllRevisionData(): Promise<void> {
  const base = await getRevisionsBaseDir();
  if (await exists(base)) {
    await remove(base, { recursive: true });
  }
}

/** Throws when the size cannot be read: that is not the same as empty. */
export async function getRevisionStorageSize(): Promise<number> {
  const base = await getRevisionsBaseDir();
  return (await exists(base)) ? await fsSize(base) : 0;
}

export async function getProjectStorageSize(
  projectId: string
): Promise<number> {
  const appData = await appDataDir();
  const paths = [
    await join(appData, "thumbnails", projectId),
    await join(appData, "revisions", projectId),
    await join(appData, "recovery", `${projectId}.json`),
  ];
  let total = 0;
  for (const p of paths) {
    try {
      if (await exists(p)) {
        total += await fsSize(p);
      }
    } catch {
      // ignore per-path errors
    }
  }
  return total;
}
