// Request and answer over a Web Worker, with progress and cancel. The
// models run in workers so decoding, inference and model downloads never
// block the editor. Both sides share the message types below.

import { CancelledError, LicenseCheckError } from "@/studio/ai/engines/types";

export interface RpcRequest<P = unknown> {
  id: number;
  method: string;
  params: P;
}

export interface RpcCancel {
  id: number;
  method: "__cancel";
}

export type RpcReply =
  | { id: number; type: "progress"; fraction: number | null; label?: string }
  | { id: number; type: "result"; value: unknown }
  | {
      id: number;
      type: "error";
      message: string;
      /** "license" for a failed License Check, "cancelled" for a cancel. */
      reason?: "license" | "cancelled";
    };

export interface CallOptions {
  onProgress?: (fraction: number | null, label?: string) => void;
  signal?: AbortSignal;
  transfer?: Transferable[];
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  onProgress?: CallOptions["onProgress"];
}

/** Main-thread side: one worker, many calls in flight. */
export class WorkerRpc {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly create: () => Worker;

  constructor(create: () => Worker) {
    this.create = create;
  }

  call<T>(method: string, params: unknown, options: CallOptions = {}) {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      if (options.signal?.aborted) {
        reject(new CancelledError());
        return;
      }
      const onAbort = () => {
        worker.postMessage({ id, method: "__cancel" } satisfies RpcCancel);
      };
      options.signal?.addEventListener("abort", onAbort, { once: true });
      this.pending.set(id, {
        resolve: (value) => {
          options.signal?.removeEventListener("abort", onAbort);
          resolve(value as T);
        },
        reject: (error) => {
          options.signal?.removeEventListener("abort", onAbort);
          reject(error);
        },
        onProgress: options.onProgress,
      });
      const request: RpcRequest = { id, method, params };
      worker.postMessage(request, options.transfer ?? []);
    });
  }

  /** Stops the worker and fails every open call (frees the model memory). */
  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.failAll("The model was unloaded");
  }

  private ensureWorker(): Worker {
    if (this.worker) {
      return this.worker;
    }
    const worker = this.create();
    worker.addEventListener("message", (event: MessageEvent<RpcReply>) =>
      this.onReply(event.data)
    );
    worker.addEventListener("error", (event: ErrorEvent) => {
      event.preventDefault();
      this.worker?.terminate();
      this.worker = null;
      this.failAll(event.message || "The model stopped unexpectedly");
    });
    this.worker = worker;
    return worker;
  }

  private failAll(message: string): void {
    const open = [...this.pending.values()];
    this.pending.clear();
    for (const call of open) {
      call.reject(new Error(message));
    }
  }

  private onReply(reply: RpcReply): void {
    const call = this.pending.get(reply.id);
    if (!call) {
      return;
    }
    if (reply.type === "progress") {
      call.onProgress?.(reply.fraction, reply.label);
      return;
    }
    this.pending.delete(reply.id);
    if (reply.type === "result") {
      call.resolve(reply.value);
      return;
    }
    if (reply.reason === "cancelled") {
      call.reject(new CancelledError());
    } else if (reply.reason === "license") {
      call.reject(new LicenseCheckError(reply.message || undefined));
    } else {
      call.reject(new Error(reply.message));
    }
  }
}

export type RpcHandler = (
  params: unknown,
  context: {
    progress: (fraction: number | null, label?: string) => void;
    cancelled: () => boolean;
  }
) => Promise<{ value: unknown; transfer?: Transferable[] }>;

/** The worker global as `serveRpc` uses it (`self` in a dedicated worker). */
export interface RpcScope {
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent) => void
  ) => void;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
}

/** The worker global. The DOM typings describe `self` as a window. */
export const workerScope = (): RpcScope => self as unknown as RpcScope;

/** Worker side: routes requests to handlers and answers. */
export const serveRpc = (
  scope: RpcScope,
  handlers: Record<string, RpcHandler>,
  classify: (error: unknown) => RpcReply & { type: "error" } = (error) => ({
    id: 0,
    type: "error",
    message: error instanceof Error ? error.message : String(error),
  })
): void => {
  const cancelled = new Set<number>();
  scope.addEventListener("message", (event: MessageEvent) => {
    const request = event.data as RpcRequest | RpcCancel;
    if (request.method === "__cancel") {
      cancelled.add(request.id);
      return;
    }
    const handler = handlers[request.method];
    const { id } = request;
    if (!handler) {
      scope.postMessage({
        id,
        type: "error",
        message: `Unknown method ${request.method}`,
      } satisfies RpcReply);
      return;
    }
    handler((request as RpcRequest).params, {
      progress: (fraction, label) =>
        scope.postMessage({
          id,
          type: "progress",
          fraction,
          label,
        } satisfies RpcReply),
      cancelled: () => cancelled.has(id),
    })
      .then(({ value, transfer }) => {
        scope.postMessage(
          cancelled.has(id)
            ? ({
                id,
                type: "error",
                message: "Cancelled",
                reason: "cancelled",
              } satisfies RpcReply)
            : ({ id, type: "result", value } satisfies RpcReply),
          transfer
        );
      })
      .catch((error: unknown) => {
        const reply = cancelled.has(id)
          ? ({
              id,
              type: "error",
              message: "Cancelled",
              reason: "cancelled",
            } satisfies RpcReply)
          : { ...classify(error), id };
        scope.postMessage(reply);
      })
      .finally(() => cancelled.delete(id));
  });
};
