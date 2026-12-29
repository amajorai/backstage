import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { useStore } from "zustand";
import { click } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import {
  GuestSession,
  HostSession,
} from "@/studio/components/collab-session-live";
import { CollabSessionSetup } from "@/studio/components/collab-session-setup";
import { STUDIO_ACCENT } from "@/studio/components/studio-theme";
import {
  type CollabSessionState,
  collabSession,
} from "@/studio/stores/collab-session-store";
import { useVideoEditorStore } from "@/studio/stores/video-editor-store";

/** The session of this app runs on another open recording. */
const SessionElsewhere = ({
  session,
  onClose,
}: {
  session: CollabSessionState;
  onClose: () => void;
}) => {
  const isHost = session.role === "host";
  return (
    <>
      <CredenzaHeader>
        <CredenzaTitle>You are in another session</CredenzaTitle>
        <CredenzaDescription>
          {isHost
            ? "You host a session on another open recording. End it to edit this one together."
            : "You joined a session on another open recording. Leave it to edit this one together."}
        </CredenzaDescription>
      </CredenzaHeader>
      <CredenzaFooter>
        <Button onClick={onClose} variant="ghost">
          Cancel
        </Button>
        <Button
          onClick={() => {
            click();
            session.leave().catch(() => undefined);
          }}
          variant="destructive"
        >
          {isHost ? "End that session" : "Leave that session"}
        </Button>
      </CredenzaFooter>
    </>
  );
};

/** Start, join, manage and leave a session on the open recording. */
export const CollabSessionDialog = ({ onClose }: { onClose: () => void }) => {
  const editor = useVideoEditorStore();
  const session = useStore(collabSession);

  const close = () => {
    const current = collabSession.getState();
    if (current.editor === editor && current.phase === "connecting") {
      current.leave().catch(() => undefined);
    }
    current.clearError();
    onClose();
  };

  let content = <CollabSessionSetup onClose={close} session={session} />;
  if (session.editor !== null && session.editor !== editor) {
    content = <SessionElsewhere onClose={close} session={session} />;
  } else if (session.phase === "live") {
    content =
      session.role === "host" ? (
        <HostSession onClose={close} session={session} />
      ) : (
        <GuestSession onClose={close} session={session} />
      );
  }

  return (
    <Credenza
      onOpenChange={(open) => {
        if (!open) {
          close();
        }
      }}
      open
    >
      <CredenzaContent
        className={cn("gap-5 sm:max-w-lg", STUDIO_ACCENT)}
        drawerClassName={STUDIO_ACCENT}
      >
        {content}
      </CredenzaContent>
    </Credenza>
  );
};
