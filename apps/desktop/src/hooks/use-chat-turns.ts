import { useMemo, useState } from "react";
import { useStore } from "zustand";
import type { AgentChatProps } from "@/components/agent-elements/types";
import { useAsRef } from "@/hooks/use-as-ref";
import { chatStatusFor, toUIMessages } from "@/lib/agent-chat-adapter";
import { type ChatTurnRunner, createChatTurns } from "@/lib/chat-turns";

type ChatTurnProps = Pick<
  AgentChatProps,
  "messages" | "onSend" | "onStop" | "status"
>;

/**
 * Chat state for an in-app assistant, returned as the props AgentChat needs.
 * `runTurn` may change every render; the latest one runs each turn.
 */
export function useChatTurns(runTurn: ChatTurnRunner): ChatTurnProps {
  const runnerRef = useAsRef(runTurn);
  const [store] = useState(() => createChatTurns(() => runnerRef.current));
  const messages = useStore(store, (s) => s.messages);
  const isLoading = useStore(store, (s) => s.isLoading);
  const { send, stop } = store.getState();

  return useMemo(
    () => ({
      messages: toUIMessages(messages),
      onSend: ({ content }) => {
        send(content);
      },
      onStop: stop,
      status: chatStatusFor(isLoading),
    }),
    [messages, isLoading, send, stop]
  );
}
