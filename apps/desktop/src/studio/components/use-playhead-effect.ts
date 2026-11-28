import { useLayoutEffect, useRef } from "react";
import { useVideoEditorStore } from "@/studio/stores/video-editor-store";

/**
 * Runs `apply` with the playhead now and on every change WITHOUT rendering the
 * component again. Playback moves the playhead on every screen frame, so
 * whatever follows it (the playhead line, the time readout) writes to the DOM
 * here; a React render per frame would cost more than the frame it shows.
 */
export const usePlayheadEffect = (
  apply: (playheadMs: number) => void
): void => {
  const store = useVideoEditorStore();
  const applyRef = useRef(apply);
  applyRef.current = apply;

  // After every render: what `apply` reads from props may have changed.
  useLayoutEffect(() => {
    applyRef.current(store.getState().playheadMs);
  });

  useLayoutEffect(
    () =>
      store.subscribe((state, previous) => {
        if (state.playheadMs !== previous.playheadMs) {
          applyRef.current(state.playheadMs);
        }
      }),
    [store]
  );
};
