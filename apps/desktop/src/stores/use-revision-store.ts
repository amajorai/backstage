import { create } from "zustand";
import { getDb } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  deleteAllProjectRevisionData,
  deleteAllRevisionData,
  deleteRevisionData,
  loadRevisionData,
  revisionDataExists,
  type SizedPages,
  type StoredPages,
  saveRevisionData,
} from "@/lib/revision-storage";

export interface RevisionMeta {
  id: string;
  projectId: string;
  createdAt: number;
  name: string;
}

const MAX_REVISIONS = 10;

interface RevisionState {
  revisions: RevisionMeta[];
  isLoading: boolean;
  loadRevisions: (projectId: string) => Promise<void>;
  createRevision: (
    projectId: string,
    work: SizedPages,
    name?: string
  ) => Promise<void>;
  restoreRevision: (
    revisionId: string,
    projectId: string
  ) => Promise<StoredPages | null>;
  // The ones below throw when the deletion failed. The list then holds what
  // is still on the disk.
  deleteRevision: (id: string, projectId: string) => Promise<void>;
  purgeProjectRevisions: (projectId: string) => Promise<void>;
  purgeAllRevisions: () => Promise<void>;
}

/** The revisions whose file is gone, such as after a deletion that broke off. */
async function goneFromDisk(revisions: RevisionMeta[]): Promise<Set<string>> {
  const found = await Promise.all(
    revisions.map((r) => revisionDataExists(r.projectId, r.id))
  );
  return new Set(revisions.filter((_, i) => !found[i]).map((r) => r.id));
}

/** After a failed deletion a part can be gone: lists only what is left. */
async function dropGoneFromList(): Promise<void> {
  const gone = await goneFromDisk(useRevisionStore.getState().revisions);
  useRevisionStore.setState((state) => ({
    revisions: state.revisions.filter((r) => !gone.has(r.id)),
  }));
}

export const useRevisionStore = create<RevisionState>()((set, get) => ({
  revisions: [],
  isLoading: false,

  loadRevisions: async (projectId) => {
    set({ isLoading: true });
    try {
      const db = await getDb();
      const results = await db.select<RevisionMeta[]>(
        "SELECT id, projectId, createdAt, name FROM project_revisions WHERE projectId = $1 ORDER BY createdAt DESC",
        [projectId]
      );
      const gone = await goneFromDisk(results);
      // Two image tabs can show their revisions side by side, so the list
      // keeps every loaded project and only this project's part is replaced.
      set((state) => ({
        revisions: [
          ...state.revisions.filter((r) => r.projectId !== projectId),
          ...results.filter((r) => !gone.has(r.id)),
        ],
        isLoading: false,
      }));
    } catch (error) {
      logger.error({ err: error }, "[Revisions] Failed to load");
      set({ isLoading: false });
    }
  },

  createRevision: async (projectId, work, name) => {
    const id = crypto.randomUUID();
    const now = Date.now();
    const revName = name ?? new Date(now).toLocaleString();
    try {
      await saveRevisionData(projectId, id, work);
      const db = await getDb();
      await db.execute(
        "INSERT INTO project_revisions (id, projectId, createdAt, name) VALUES ($1, $2, $3, $4)",
        [id, projectId, now, revName]
      );
      // Prune oldest beyond MAX_REVISIONS
      const all = await db.select<{ id: string }[]>(
        "SELECT id FROM project_revisions WHERE projectId = $1 ORDER BY createdAt DESC",
        [projectId]
      );
      if (all.length > MAX_REVISIONS) {
        const toDelete = all.slice(MAX_REVISIONS);
        for (const rev of toDelete) {
          try {
            await deleteRevisionData(projectId, rev.id);
            await db.execute("DELETE FROM project_revisions WHERE id = $1", [
              rev.id,
            ]);
          } catch (error) {
            // The new revision is saved. The next save tries this one again.
            logger.error({ err: error }, "[Revisions] Failed to prune");
          }
        }
      }
      await get().loadRevisions(projectId);
    } catch (error) {
      logger.error({ err: error }, "[Revisions] Failed to create");
    }
  },

  restoreRevision: async (revisionId, projectId) => {
    try {
      return await loadRevisionData(projectId, revisionId);
    } catch (error) {
      logger.error({ err: error }, "[Revisions] Failed to restore");
      return null;
    }
  },

  deleteRevision: async (id, projectId) => {
    try {
      await deleteRevisionData(projectId, id);
      const db = await getDb();
      await db.execute("DELETE FROM project_revisions WHERE id = $1", [id]);
      set((state) => ({
        revisions: state.revisions.filter((r) => r.id !== id),
      }));
    } catch (error) {
      logger.error({ err: error }, "[Revisions] Failed to delete");
      await dropGoneFromList();
      throw error;
    }
  },

  purgeProjectRevisions: async (projectId) => {
    try {
      await deleteAllProjectRevisionData(projectId);
      const db = await getDb();
      await db.execute("DELETE FROM project_revisions WHERE projectId = $1", [
        projectId,
      ]);
      set((state) => ({
        revisions: state.revisions.filter((r) => r.projectId !== projectId),
      }));
    } catch (error) {
      logger.error({ err: error }, "[Revisions] Failed to purge project");
      await dropGoneFromList();
      throw error;
    }
  },

  purgeAllRevisions: async () => {
    try {
      await deleteAllRevisionData();
      const db = await getDb();
      await db.execute("DELETE FROM project_revisions");
      set({ revisions: [] });
    } catch (error) {
      logger.error({ err: error }, "[Revisions] Failed to purge all");
      await dropGoneFromList();
      throw error;
    }
  },
}));
