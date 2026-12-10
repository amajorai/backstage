import { create } from "zustand";
import {
  type AiGenerationNode,
  type AiProjectGraph,
  type AiProjectRecord,
  computeTreeLayout,
  createAiProject,
  deleteAiProject,
  listAiProjects,
  loadProjectGraph,
  renameAiProject,
  renameAiProjectIfNamed,
  saveNodeImage,
  saveProjectGraph,
} from "@/lib/ai-project-storage";
import { autoTitleFor, DEFAULT_SESSION_NAME } from "@/lib/ai-project-title";

/** The text of an error, safe to show. */
const messageOf = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

/** Thrown when images land for a session that was deleted while they ran. */
export class SessionDeletedError extends Error {
  constructor() {
    super("The session was deleted before the images arrived.");
    this.name = "SessionDeletedError";
  }
}

export interface AddGenerationArgs {
  /** The session the images belong to. It need not be the open one. */
  projectId: string;
  images: string[];
  prompt: string;
  autoPrompt: string;
  model: string;
  /** The generation it branches from, or null for a new tree. */
  parentNodeId: string | null;
  /** Which image of the parent it was made from. */
  parentImageIndex?: number;
}

interface AiProjectStore {
  projects: AiProjectRecord[];
  isLoaded: boolean;
  /** Why the list of sessions could not be read, or null. */
  loadError: string | null;
  openProjectId: string | null;
  /** The open session's tree; null while it is read or when it failed. */
  openGraph: AiProjectGraph | null;
  /** Why the open session could not be read, or null. */
  openError: string | null;

  load: () => Promise<void>;
  createProject: (name?: string) => Promise<string>;
  openProject: (id: string) => Promise<void>;
  closeProject: () => void;
  renameProject: (id: string, name: string) => Promise<void>;
  removeProject: (id: string) => Promise<void>;

  /** Saves a finished generation into its session and selects it. */
  addGeneration: (args: AddGenerationArgs) => Promise<string>;

  /** Picks the generation (and its image) the next one branches from. */
  setActiveNode: (nodeId: string | null, imageIndex?: number) => Promise<void>;
}

// Trees are written one at a time: two generations that finish together
// would otherwise each save the tree without the other.
let writeQueue: Promise<unknown> = Promise.resolve();
const queued = <T>(task: () => Promise<T>): Promise<T> => {
  const run = writeQueue.then(task, task);
  writeQueue = run.catch(() => undefined);
  return run;
};

export const useAiProjectStore = create<AiProjectStore>((set, get) => ({
  projects: [],
  isLoaded: false,
  loadError: null,
  openProjectId: null,
  openGraph: null,
  openError: null,

  load: async () => {
    // A retry shows the list loading again, not the old error.
    set({ loadError: null });
    try {
      const projects = await listAiProjects();
      set({ projects, isLoaded: true, loadError: null });
    } catch (err) {
      set({ loadError: messageOf(err) });
    }
  },

  createProject: async (name = DEFAULT_SESSION_NAME) => {
    const id = crypto.randomUUID();
    await createAiProject(id, name);
    const projects = await listAiProjects();
    set({ projects, isLoaded: true });
    return id;
  },

  openProject: async (id) => {
    set({ openProjectId: id, openGraph: null, openError: null });
    try {
      // Read after any write in flight, so a generation landing now is kept.
      const graph = await queued(() => loadProjectGraph(id));
      if (get().openProjectId === id) {
        set({ openGraph: graph });
      }
    } catch (err) {
      if (get().openProjectId === id) {
        set({ openError: messageOf(err) });
      }
    }
  },

  closeProject: () => {
    set({ openProjectId: null, openGraph: null, openError: null });
  },

  renameProject: async (id, name) => {
    await renameAiProject(id, name);
    const projects = await listAiProjects();
    set({ projects });
  },

  removeProject: async (id) => {
    // In the write queue, so a generation saving now cannot write the
    // session's files back after they are removed.
    await queued(() => deleteAiProject(id));
    const projects = await listAiProjects();
    const { openProjectId } = get();
    if (openProjectId === id) {
      set({ projects, openProjectId: null, openGraph: null });
    } else {
      set({ projects });
    }
  },

  addGeneration: (args) =>
    queued(async () => {
      const { projectId, images, parentNodeId, parentImageIndex } = args;
      const known = (await listAiProjects()).find((p) => p.id === projectId);
      if (!known) {
        throw new SessionDeletedError();
      }
      const { openProjectId, openGraph } = get();
      const graph =
        openProjectId === projectId && openGraph
          ? openGraph
          : await loadProjectGraph(projectId);

      const nodeId = crypto.randomUUID();
      await Promise.all(
        images.map((url, i) => saveNodeImage(projectId, nodeId, i, url))
      );

      const newNode: AiGenerationNode = {
        id: nodeId,
        parentId: parentNodeId,
        position: { x: 0, y: 0 },
        prompt: args.prompt,
        autoPrompt: args.autoPrompt,
        model: args.model,
        imageCount: images.length,
        timestamp: Date.now(),
        ...(parentNodeId && parentImageIndex !== undefined
          ? { parentImageIndex }
          : {}),
      };

      const nodes = [...graph.nodes, newNode];
      const positions = computeTreeLayout(nodes);
      // New node objects, so the previous graph snapshot keeps its positions.
      const updatedNodes = nodes.map((n) => ({
        ...n,
        position: positions.get(n.id) ?? n.position,
      }));

      const updatedGraph: AiProjectGraph = {
        schemaVersion: 1,
        nodes: updatedNodes,
        activeNodeId: nodeId,
        activeImageIndex: 0,
      };

      await saveProjectGraph(projectId, updatedGraph);
      // A session still on the default name is named after its first prompt.
      // Only while it still has that name: a rename typed during the run wins.
      const title = autoTitleFor(known.name, args.prompt);
      if (title) {
        await renameAiProjectIfNamed(projectId, DEFAULT_SESSION_NAME, title);
      }

      // The list again, for the new change time (and name).
      const projects = await listAiProjects();
      if (get().openProjectId === projectId) {
        set({ openGraph: updatedGraph, projects });
      } else {
        set({ projects });
      }
      return nodeId;
    }),

  setActiveNode: async (nodeId, imageIndex = 0) => {
    const { openProjectId, openGraph } = get();
    if (!(openProjectId && openGraph)) return;
    // Shown at once; the file follows, written from the tree as it is then
    // (a generation saved in between must not be dropped).
    set({
      openGraph: {
        ...openGraph,
        activeNodeId: nodeId,
        activeImageIndex: nodeId ? imageIndex : 0,
      },
    });
    await queued(async () => {
      const current = get();
      if (current.openProjectId === openProjectId && current.openGraph) {
        await saveProjectGraph(openProjectId, current.openGraph);
      }
    });
    // The session's card shows the open generation, so the list needs the
    // new change time too.
    const projects = await listAiProjects();
    set({ projects });
  },
}));
