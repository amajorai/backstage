// The demo's example work: images, folders and recordings. The files sit in
// `public/seed/` and `manifest.json` lists them with the database rows. Dates
// are stored as ages, so the gallery always reads "2 days ago", never a date
// from when the seed was made.
//
// To change the examples, run the demo in dev, edit them in the app itself and
// call `__demo.saveSeed()` in the console (see seed-writer.ts).

import {
  addSeedFile,
  allFiles,
  fetchSeedFileEarly,
  readFile,
  writeFile,
} from "./vfs";

interface SeedThumbnail {
  canvasHeight: number | null;
  canvasWidth: number | null;
  createdAgeMs: number;
  folderId: string | null;
  id: string;
  name: string;
  updatedAgeMs: number;
}

interface SeedFolder {
  color: string | null;
  createdAgeMs: number;
  id: string;
  name: string;
  sortOrder: number;
}

interface SeedManifest {
  /** Path in the demo file system and size in bytes. */
  files: [string, number][];
  folders: SeedFolder[];
  thumbnails: SeedThumbnail[];
}

const RECORDING_PROJECT = /^\/appdata\/recordings\/[^/]+\/project\.json$/;
const PREVIEW = /\/thumbnails\/[^/]+\/preview\.webp$/;
const HOUR = 3_600_000;

let previews: Promise<unknown> = Promise.resolve();

/** Done when the pictures of the gallery are here (or failed to load). */
export const seedPreviewsReady = async (): Promise<void> => {
  await previews;
};

/**
 * Gives each seed recording a fresh date: the first is three hours old, each
 * next one a day older. A recording keeps its date in its own project file.
 */
const freshenRecordings = async (paths: string[]): Promise<void> => {
  const now = Date.now();
  let age = 3 * HOUR;
  for (const path of paths.filter((file) => RECORDING_PROJECT.test(file))) {
    const project = JSON.parse(
      new TextDecoder().decode(await readFile(path))
    ) as Record<string, unknown>;
    const date = new Date(now - age).toISOString();
    project.createdAt = date;
    project.updatedAt = date;
    writeFile(path, new TextEncoder().encode(JSON.stringify(project)));
    age += 24 * HOUR;
  }
};

const seedUrl = (path: string): string =>
  `${import.meta.env.BASE_URL}seed${path}`;

/** Registers the seed files and fills the database. Run before the app. */
export const loadSeed = async (): Promise<void> => {
  const response = await fetch(seedUrl("/manifest.json"));
  if (!response.ok) {
    return;
  }
  const manifest = (await response.json()) as SeedManifest;
  for (const [path, size] of manifest.files) {
    addSeedFile(path, seedUrl(path), size);
  }
  const paths = manifest.files.map(([path]) => path);
  // The first screen is these pictures, so they download while the database
  // fills and the app starts.
  previews = Promise.all(
    paths.filter((path) => PREVIEW.test(path)).map(fetchSeedFileEarly)
  );
  await freshenRecordings(paths);
  // The app's own database module creates the tables (its migrations).
  const { getDb } = await import("@/lib/db");
  const db = await getDb();
  const now = Date.now();
  for (const folder of manifest.folders) {
    await db.execute(
      "INSERT INTO folders (id, name, createdAt, sortOrder, color) VALUES ($1, $2, $3, $4, $5)",
      [
        folder.id,
        folder.name,
        now - folder.createdAgeMs,
        folder.sortOrder,
        folder.color,
      ]
    );
  }
  for (const item of manifest.thumbnails) {
    await db.execute(
      "INSERT INTO thumbnails (id, name, createdAt, updatedAt, canvasWidth, canvasHeight, folderId) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [
        item.id,
        item.name,
        now - item.createdAgeMs,
        now - item.updatedAgeMs,
        item.canvasWidth,
        item.canvasHeight,
        item.folderId,
      ]
    );
  }
};

/**
 * Dev only: writes the app's current files and rows back to `public/seed/`
 * through the dev server, so the examples can be made in the app itself.
 */
export const saveSeed = async (): Promise<string> => {
  const { getDb } = await import("@/lib/db");
  const db = await getDb();
  const now = Date.now();
  const thumbnails = await db.select<Record<string, unknown>[]>(
    "SELECT * FROM thumbnails WHERE archivedAt IS NULL ORDER BY updatedAt DESC"
  );
  const folders = await db.select<Record<string, unknown>[]>(
    "SELECT * FROM folders ORDER BY sortOrder"
  );
  const files = allFiles().filter(([path]) => path.startsWith("/appdata/"));
  const manifest: SeedManifest = {
    files: files.map(([path, size]) => [path, size]),
    folders: folders.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      createdAgeMs: now - Number(row.createdAt),
      sortOrder: Number(row.sortOrder ?? 0),
      color: (row.color as string | null) ?? null,
    })),
    thumbnails: thumbnails.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      createdAgeMs: now - Number(row.createdAt),
      updatedAgeMs: now - Number(row.updatedAt),
      canvasWidth: (row.canvasWidth as number | null) ?? null,
      canvasHeight: (row.canvasHeight as number | null) ?? null,
      folderId: (row.folderId as string | null) ?? null,
    })),
  };
  for (const [path] of files) {
    const bytes = await readFile(path);
    await fetch(`/__demo/seed?path=${encodeURIComponent(path)}`, {
      method: "POST",
      body: bytes as Uint8Array<ArrayBuffer>,
    });
  }
  await fetch("/__demo/seed?manifest=1", {
    method: "POST",
    body: JSON.stringify(manifest, null, 2),
  });
  return `Saved ${files.length} files, ${thumbnails.length} images and ${folders.length} folders.`;
};
