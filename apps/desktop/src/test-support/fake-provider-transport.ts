// Fakes for tests of the provider transport: a transport that records what
// was sent and answers from memory, and helpers to look at a rejection.
import {
  createProviderFetch,
  type ProviderRequestPayload,
  type ProviderResponseHead,
  type ProviderTransport,
} from "@/lib/ai-providers/provider-fetch";

const encoder = new TextEncoder();
export const bytes = (text: string): Uint8Array => encoder.encode(text);

export interface FakeTransportOptions {
  /** Body pieces handed out by `read`, then the end. */
  chunks?: Uint8Array[];
  head?: Partial<ProviderResponseHead>;
  /** Makes `read` fail once this many pieces were read. */
  readFailsAfter?: number;
  readFailure?: unknown;
  sendFailure?: unknown;
}

export const fakeTransport = (options: FakeTransportOptions = {}) => {
  const sent: ProviderRequestPayload[] = [];
  const cancelled: string[] = [];
  let reads = 0;
  const queue = [...(options.chunks ?? [])];
  const transport: ProviderTransport = {
    send: (request) => {
      sent.push(request);
      if (options.sendFailure !== undefined) {
        return Promise.reject(options.sendFailure);
      }
      return Promise.resolve({
        status: 200,
        statusText: "OK",
        headers: [["content-type", "application/json"]],
        ...options.head,
      });
    },
    read: () => {
      if (
        options.readFailsAfter !== undefined &&
        reads >= options.readFailsAfter
      ) {
        return Promise.reject(options.readFailure ?? "provider_http:network");
      }
      reads += 1;
      return Promise.resolve(queue.shift() ?? null);
    },
    cancel: (id) => {
      cancelled.push(id);
      return Promise.resolve();
    },
  };
  return { transport, sent, cancelled, readCount: () => reads };
};

export const makeFetch = (
  options: FakeTransportOptions = {},
  approved: string | null = null
) => {
  const fake = fakeTransport(options);
  let next = 0;
  const providerFetch = createProviderFetch({
    transport: fake.transport,
    approvedCustomOrigin: () => Promise.resolve(approved),
    newId: () => {
      next += 1;
      return `req-${next}`;
    },
  });
  return { ...fake, providerFetch };
};

export const caught = async (
  work: () => Promise<unknown>
): Promise<unknown> => {
  try {
    await work();
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
};

export const everythingIn = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return String(error);
  }
  return [
    error.name,
    error.message,
    error.stack ?? "",
    JSON.stringify(error),
    Object.getOwnPropertyNames(error)
      .map((name) =>
        String((error as unknown as Record<string, unknown>)[name])
      )
      .join("\n"),
  ].join("\n");
};
