import { createStore } from "zustand/vanilla";
import type { SimpleChatMessage } from "@/lib/agent-chat-adapter";

/**
 * Runs one chat turn and resolves with the assistant's reply. Gets the user's
 * trimmed text, the transcript before this turn and a signal that aborts when
 * the user presses stop. A thrown error becomes an "Error: ..." reply.
 */
export type ChatTurnRunner = (
  text: string,
  history: SimpleChatMessage[],
  signal: AbortSignal
) => Promise<string>;

export interface ChatTurnsState {
  messages: SimpleChatMessage[];
  isLoading: boolean;
  send: (text: string) => Promise<void>;
  stop: () => void;
}

const UNEXPECTED_ERROR = "An unexpected error occurred. Please try again.";
export const STOPPED_REPLY = "Stopped.";

/**
 * Transcript and turn state of an in-app assistant chat. Each send starts a
 * new turn; a stopped or superseded turn's reply is dropped when it resolves.
 */
export function createChatTurns(getRunner: () => ChatTurnRunner) {
  let turnId = 0;
  let controller: AbortController | null = null;

  return createStore<ChatTurnsState>()((set, get) => {
    const append = (role: SimpleChatMessage["role"], content: string) =>
      set((state) => ({
        messages: [
          ...state.messages,
          { id: crypto.randomUUID(), role, content },
        ],
      }));

    return {
      messages: [],
      isLoading: false,

      send: async (text) => {
        const trimmed = text.trim();
        if (!trimmed || get().isLoading) return;

        turnId += 1;
        const thisTurn = turnId;
        const history = get().messages;
        const turnController = new AbortController();
        controller = turnController;
        append("user", trimmed);
        set({ isLoading: true });

        let reply: string;
        try {
          reply = await getRunner()(trimmed, history, turnController.signal);
        } catch (err) {
          reply =
            err instanceof Error ? `Error: ${err.message}` : UNEXPECTED_ERROR;
        }
        if (thisTurn !== turnId) return;
        controller = null;
        append("assistant", reply);
        set({ isLoading: false });
      },

      stop: () => {
        // ACP turns cannot truly be cancelled: invalidate the in-flight turn so
        // its reply is dropped, and close the turn with a marker so the feed
        // stops showing the processing indicator (which keys off a trailing
        // user turn with no reply). Runners that can cancel use the signal.
        turnId += 1;
        controller?.abort();
        controller = null;
        set({ isLoading: false });
        append("assistant", STOPPED_REPLY);
      },
    };
  });
}
