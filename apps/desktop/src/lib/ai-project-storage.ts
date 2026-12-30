import { appDataDir, join } from "@tauri-apps/api/path";
import { exists, readFile, remove } from "@tauri-apps/plugin-fs";
import { getDb } from "@/lib/db";
import {
  bytesToDataUrl,
  dataUrlToBytes,
  ensureDir,
  writeFileWhole,
} from "@/lib/fs-utils";
import { migrate } from "@/lib/schema-migration";

const AI_PROJECTS_DIR = "ai-projects";
const GRAPH_SCHEMA_VERSION = 1;

export interface AiGenerationNode {
  id: string;
  parentId: string | null;
  position: { x: number; y: number };
  prompt: string;
  autoPrompt: string;
  model: string;
  imageCount: number;
  timestamp: number;
  /**
   * Which image of the parent this generation was made from. Generations
   * from before branches used their parent's image have none.
   */
  parentImageIndex?: number;
}

export interface AiProjectGraph {
  schemaVersion: number;
  nodes: AiGenerationNode[];
  /** The generation the next one branches from; null starts a new tree. */
  activeNodeId: string | null;
  /** Which image of the active generation it branches from (0 when unset). */
  activeImageIndex?: number;
}

export interface AiProjectRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

const graphMigrations = {
  // v0 had no schemaVersion. Same shape, so only stamp the version.
  0: (d: Record<string, unknown>) => ({ ...d, schemaVersion: 1 }),
} as const;

async function getBaseDir(): Promise<string> {
  const appData = await appDataDir();
  return join(appData, AI_PROJECTS_DIR);
}

async function getProjectDir(projectId: string): Promise<string> {
  const base = await getBaseDir();
  return join(base, projectId);
}

export async function createAiProject(id: string, name: string): Promise<void> {
  const db = await getDb();
  const now = Date.now();
  await db.execute(
    "INSERT INTO ai_projects (id, name, createdAt, updatedAt) VALUES (?, ?, ?, ?)",
    [id, name, now, now]
  );
  const dir = await getProjectDir(id);
  await ensureDir(dir);
  const emptyGraph: AiProjectGraph = {
    schemaVersion: GRAPH_SCHEMA_VERSION,
    nodes: [],
    activeNodeId: null,
  };
  await writeGraphFile(dir, emptyGraph);
}

export async function listAiProjects(): Promise<AiProjectRecord[]> {
  const db = await getDb();
  return db.select<AiProjectRecord[]>(
    "SELECT * FROM ai_projects ORDER BY updatedAt DESC"
  );
}

export async function renameAiProject(id: string, name: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE ai_projects SET name = ?, updatedAt = ? WHERE id = ?",
    [name, Date.now(), id]
  );
}

/**
 * Renames a session only while it still has the name `from`, so a name the
 * user typed in the meantime is kept.
 */
export async function renameAiProjectIfNamed(
  id: string,
  from: string,
  to: string
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE ai_projects SET name = ?, updatedAt = ? WHERE id = ? AND name = ?",
    [to, Date.now(), id, from]
  );
}

export async function deleteAiProject(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM ai_projects WHERE id = ?", [id]);
  const dir = await getProjectDir(id);
  if (await exists(dir)) {
    await remove(dir, { recursive: true });
  }
}

async function graphPath(projectId: string): Promise<string> {
  const dir = await getProjectDir(projectId);
  return join(dir, "graph.json");
}

async function writeGraphFile(
  dir: string,
  graph: AiProjectGraph
): Promise<void> {
  const path = await join(dir, "graph.json");
  await writeFileWhole(path, new TextEncoder().encode(JSON.stringify(graph)));
}

export async function loadProjectGraph(
  projectId: string
): Promise<AiProjectGraph> {
  const path = await graphPath(projectId);
  if (!(await exists(path))) {
    return {
      schemaVersion: GRAPH_SCHEMA_VERSION,
      nodes: [],
      activeNodeId: null,
    };
  }
  const bytes = await readFile(path);
  const raw = JSON.parse(new TextDecoder().decode(bytes));
  return migrate<AiProjectGraph>(raw, graphMigrations, GRAPH_SCHEMA_VERSION);
}

export async function saveProjectGraph(
  projectId: string,
  graph: AiProjectGraph
): Promise<void> {
  const db = await getDb();
  const dir = await getProjectDir(projectId);
  await ensureDir(dir);
  await writeGraphFile(dir, { ...graph, schemaVersion: GRAPH_SCHEMA_VERSION });
  await db.execute("UPDATE ai_projects SET updatedAt = ? WHERE id = ?", [
    Date.now(),
    projectId,
  ]);
}

export async function saveNodeImage(
  projectId: string,
  nodeId: string,
  index: number,
  dataUrl: string
): Promise<void> {
  const dir = await getProjectDir(projectId);
  await ensureDir(dir);
  const path = await join(dir, `${nodeId}_${index}.webp`);
  await writeFileWhole(path, dataUrlToBytes(dataUrl));
}

/** The type of an image file, read from its first bytes. */
export const sniffImageType = (bytes: Uint8Array): string => {
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
    return "image/webp";
  }
  if (ascii(0, 3) === "GIF") {
    return "image/gif";
  }
  return "image/png";
};

/**
 * The images of one generation, in order, as data URLs. An image whose file
 * is gone or unreadable is null, so the others keep their index (a branch
 * names its source image by index). Files are named `.webp` for history but
 * hold whatever the provider returned, so the type is read from the bytes.
 */
export async function loadNodeImages(
  projectId: string,
  nodeId: string,
  imageCount: number
): Promise<(string | null)[]> {
  const dir = await getProjectDir(projectId);
  return Promise.all(
    Array.from({ length: imageCount }, async (_, i) => {
      try {
        const path = await join(dir, `${nodeId}_${i}.webp`);
        if (!(await exists(path))) {
          return null;
        }
        const bytes = await readFile(path);
        return bytesToDataUrl(bytes, sniffImageType(bytes));
      } catch {
        return null;
      }
    })
  );
}

export function computeTreeLayout(
  nodes: AiGenerationNode[]
): Map<string, { x: number; y: number }> {
  const NODE_W = 240;
  const NODE_H = 220;
  const H_GAP = 40;
  const V_GAP = 60;

  const childrenMap = new Map<string | null, string[]>();
  for (const n of nodes) {
    if (!childrenMap.has(n.parentId)) {
      childrenMap.set(n.parentId, []);
    }
    childrenMap.get(n.parentId)?.push(n.id);
  }

  const positions = new Map<string, { x: number; y: number }>();
  let leafX = 0;

  function dfs(nodeId: string, depth: number): void {
    const children = childrenMap.get(nodeId) ?? [];
    if (children.length === 0) {
      positions.set(nodeId, {
        x: leafX * (NODE_W + H_GAP),
        y: depth * (NODE_H + V_GAP),
      });
      leafX++;
      return;
    }
    const startLeaf = leafX;
    for (const child of children) {
      dfs(child, depth + 1);
    }
    const endLeaf = leafX - 1;
    const startX = startLeaf * (NODE_W + H_GAP);
    const endX = endLeaf * (NODE_W + H_GAP);
    positions.set(nodeId, {
      x: (startX + endX) / 2,
      y: depth * (NODE_H + V_GAP),
    });
  }

  for (const root of childrenMap.get(null) ?? []) {
    dfs(root, 0);
  }

  return positions;
}
