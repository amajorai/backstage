import { useCallback, useEffect, useRef } from "react";
import { useOptionalVideoEditorStore } from "@/studio/stores/video-editor-store";

export interface HistoryTransaction {
  /** Opens the transaction (ignored when one is already open). */
  start: () => void;
  /** Closes it as ONE history entry, or none when nothing changed. */
  finish: () => void;
  readonly active: () => boolean;
}

/**
 * Wraps a drag (slider, color area, trim handle) in `begin()` / `end(label)`
 * exactly once, however many updates it sends. Safe against a missing end:
 * a stray `finish` is ignored and an open transaction is closed on unmount.
 * Outside an editor there is no history, and it does nothing.
 */
export const useHistoryTransaction = (label: string): HistoryTransaction => {
  const store = useOptionalVideoEditorStore();
  const activeRef = useRef(false);
  const labelRef = useRef(label);
  labelRef.current = label;

  const finish = useCallback(() => {
    if (!activeRef.current) {
      return;
    }
    activeRef.current = false;
    store?.getState().end(labelRef.current);
  }, [store]);

  const start = useCallback(() => {
    if (activeRef.current) {
      return;
    }
    activeRef.current = true;
    store?.getState().begin();
  }, [store]);

  const active = useCallback(() => activeRef.current, []);

  useEffect(() => finish, [finish]);

  return { start, finish, active };
};
