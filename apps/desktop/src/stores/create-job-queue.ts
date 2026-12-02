import { messageOf } from "@/lib/error-message";

export type JobStatus = "pending" | "processing" | "done" | "error";

/** One entry of a job queue: the queue owns id, status and error. */
export interface JobItem {
  id: string;
  status: JobStatus;
  /** Why the item failed, as a sentence to show (no "Error:" prefix). */
  error?: string;
}

/** The part of a queue store that every job queue shares. */
export interface JobQueueSlice<Item extends JobItem> {
  queue: Item[];
  isProcessing: boolean;
  processQueue: () => Promise<void>;
  removeFromQueue: (id: string) => void;
  clearCompleted: () => void;
}

type SetQueue<Item extends JobItem> = (
  partial:
    | Partial<JobQueueSlice<Item>>
    | ((state: JobQueueSlice<Item>) => Partial<JobQueueSlice<Item>>)
) => void;

export interface JobQueueOptions<Item extends JobItem> {
  /**
   * Does the work for one item. `update` patches the item while it runs (for
   * example a progress stage); the returned patch is merged in when it is done.
   */
  run: (
    item: Item,
    update: (patch: Partial<Item>) => void
  ) => Promise<Partial<Item> | undefined>;
  /** Called with the thrown error before the item is marked as failed. */
  onError?: (error: unknown) => void;
}

/**
 * Builds the shared state and actions of a sequential job queue for a zustand
 * store: items run one at a time in the order they were added. Returns the
 * slice to spread into the store and `enqueue` for the store's add actions.
 */
export function createJobQueue<Item extends JobItem>(
  set: SetQueue<Item>,
  get: () => JobQueueSlice<Item>,
  { run, onError }: JobQueueOptions<Item>
) {
  const patchItem = (id: string, patch: Partial<Item> | Partial<JobItem>) =>
    set((state) => ({
      queue: state.queue.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }));

  const hasPending = () =>
    get().queue.some((item) => item.status === "pending");

  const slice: JobQueueSlice<Item> = {
    queue: [],
    isProcessing: false,

    processQueue: async () => {
      const { queue, isProcessing } = get();
      if (isProcessing) return;
      const pendingItem = queue.find((item) => item.status === "pending");
      if (!pendingItem) return;

      set({ isProcessing: true });
      patchItem(pendingItem.id, { status: "processing" });
      try {
        const result = await run(pendingItem, (patch) =>
          patchItem(pendingItem.id, patch)
        );
        patchItem(pendingItem.id, { ...result, status: "done" });
      } catch (error) {
        onError?.(error);
        patchItem(pendingItem.id, {
          status: "error",
          error: messageOf(error),
        });
      }
      set({ isProcessing: false });

      if (hasPending()) get().processQueue();
    },

    removeFromQueue: (id) =>
      set((state) => ({
        queue: state.queue.filter((item) => item.id !== id),
      })),

    clearCompleted: () =>
      set((state) => ({
        queue: state.queue.filter(
          (item) => item.status !== "done" && item.status !== "error"
        ),
      })),
  };

  /** Adds new pending items and starts the queue if it is idle. */
  const enqueue = (items: Omit<Item, "id" | "status">[]) => {
    const newItems = items.map(
      (item) =>
        ({ ...item, id: crypto.randomUUID(), status: "pending" }) as Item
    );
    set((state) => ({ queue: [...state.queue, ...newItems] }));
    if (!get().isProcessing) get().processQueue();
  };

  return { slice, enqueue };
}
