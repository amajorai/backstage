import { describe, expect, test } from "bun:test";
import { type ChatTurnRunner, createChatTurns } from "@/lib/chat-turns";

function deferred() {
  let resolve: (value: string) => void = () => undefined;
  const promise = new Promise<string>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const transcript = (store: ReturnType<typeof createChatTurns>) =>
  store.getState().messages.map((m) => `${m.role}: ${m.content}`);

describe("createChatTurns", () => {
  test("sends trimmed text with the prior history and appends the reply", async () => {
    const calls: [string, number][] = [];
    const runner: ChatTurnRunner = async (text, history) => {
      calls.push([text, history.length]);
      return `re ${text}`;
    };
    const store = createChatTurns(() => runner);

    await store.getState().send("  hi  ");
    await store.getState().send("again");
    await store.getState().send("   ");

    expect(calls).toEqual([
      ["hi", 0],
      ["again", 2],
    ]);
    expect(transcript(store)).toEqual([
      "user: hi",
      "assistant: re hi",
      "user: again",
      "assistant: re again",
    ]);
    expect(store.getState().isLoading).toBe(false);
  });

  test("ignores sends while a turn is running", async () => {
    const reply = deferred();
    const store = createChatTurns(() => () => reply.promise);
    const first = store.getState().send("one");
    expect(store.getState().isLoading).toBe(true);
    await store.getState().send("two");
    reply.resolve("done");
    await first;
    expect(transcript(store)).toEqual(["user: one", "assistant: done"]);
  });

  test("turns a thrown error into an error reply", async () => {
    const store = createChatTurns(() => async () => {
      throw new Error("offline");
    });
    await store.getState().send("hello");
    expect(transcript(store)).toEqual([
      "user: hello",
      "assistant: Error: offline",
    ]);
  });

  test("stop aborts the turn, drops its late reply and adds a marker", async () => {
    const reply = deferred();
    let signal: AbortSignal | undefined;
    const store = createChatTurns(() => (_text, _history, s) => {
      signal = s;
      return reply.promise;
    });
    const pending = store.getState().send("slow");
    store.getState().stop();
    expect(signal?.aborted).toBe(true);
    expect(store.getState().isLoading).toBe(false);

    reply.resolve("late");
    await pending;
    expect(transcript(store)).toEqual(["user: slow", "assistant: Stopped."]);
  });
});
