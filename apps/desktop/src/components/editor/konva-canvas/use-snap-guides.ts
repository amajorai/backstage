import { useCallback, useState } from "react";
import { NO_SNAP_GUIDES, type SnapGuides } from "@/lib/canvas-snap";

const isEmpty = ({ horizontal, vertical }: SnapGuides): boolean =>
  horizontal.length + vertical.length === 0;

/** The lines that show what a moved or resized layer lines up with. */
export function useSnapGuides() {
  const [guides, setGuides] = useState<SnapGuides>(NO_SNAP_GUIDES);
  const showGuides = useCallback((next: SnapGuides) => {
    // Most moves line up with nothing: no new render for those
    setGuides((before) => (isEmpty(before) && isEmpty(next) ? before : next));
  }, []);
  return { guides, showGuides };
}
