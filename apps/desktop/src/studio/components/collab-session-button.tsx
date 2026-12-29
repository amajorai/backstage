import { Button } from "@repo/ui/button";
import { UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { click } from "@/lib/sounds";
import { CollabSessionDialog } from "@/studio/components/collab-session-dialog";
import { collabSession } from "@/studio/stores/collab-session-store";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";

/**
 * The way into editing together, in the header (only with the collaboration
 * switch on). A session belongs to the open recording: it ends when this
 * editor closes or the page goes away.
 */
export const CollabSessionButton = () => {
  const editor = useVideoEditorStore();
  const inSession = useVideoEditor((state) => state.collab !== null);
  const isOwnSession = useStore(
    collabSession,
    (state) => state.editor === editor
  );
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const leave = () => {
      collabSession
        .getState()
        .leaveEditor(editor)
        .catch(() => undefined);
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [editor]);

  // The two editors of the session demo are in a session of their own.
  if (inSession && !isOwnSession) {
    return null;
  }
  return (
    <>
      <Button
        aria-label="Edit together"
        onClick={() => {
          click();
          setOpen(true);
        }}
        size="icon-sm"
        title="Edit together"
        variant="ghost"
      >
        <UserPlus />
      </Button>
      {open && <CollabSessionDialog onClose={() => setOpen(false)} />}
    </>
  );
};
