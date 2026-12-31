import { Button } from "@repo/ui/button";
import {
  CredenzaBody,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { toast } from "@yusufceng1z/ding-react";
import { Copy, Plus, X } from "lucide-react";
import { useState } from "react";
import type { InviteAccess } from "@/collab/iroh-transport";
import { peerName } from "@/collab/peer-display";
import { messageOf } from "@/lib/error-message";
import { click } from "@/lib/sounds";
import { collabStatusText } from "@/studio/components/CollabPeers";
import { CollabNotice } from "@/studio/components/collab-session-notice";
import { SegmentedField } from "@/studio/components/SegmentedField";
import {
  HOST_NOTE_TEXT,
  WATCH_REASON_TEXT,
} from "@/studio/lib/collab-session-text";
import {
  type CollabSessionState,
  mayInvite,
  type SessionInvite,
} from "@/studio/stores/collab-session-store";
import { useVideoEditor } from "@/studio/stores/video-editor-store";

interface LiveSessionProps {
  session: CollabSessionState;
  onClose: () => void;
}

const ACCESS_OPTIONS = [
  { value: "editor", label: "Can edit" },
  { value: "viewer", label: "Can watch" },
] as const;

const ACCESS_LABELS: Record<InviteAccess, string> = {
  editor: "Can edit",
  viewer: "Can watch",
};

const copyInvite = async (invite: SessionInvite): Promise<void> => {
  try {
    await navigator.clipboard.writeText(invite.link);
    toast.success("Invite copied", {
      description: "It works for one person. Send it only to them.",
    });
  } catch {
    toast.error("The invite could not be copied", {
      description: "Use the copy button next to it to try again.",
    });
  }
};

const InviteRow = ({
  invite,
  guestName,
  onRemove,
}: {
  invite: SessionInvite;
  /** The name of the guest who is here with it, or null. */
  guestName: string | null;
  onRemove: () => void;
}) => {
  let who = "Not used yet";
  if (invite.peerId) {
    who = invite.connected ? (guestName ?? "Joining") : "Not connected";
  }
  return (
    <li className="flex items-center gap-2 rounded-2xl bg-muted/50 py-2 pr-2 pl-4 text-sm">
      <span className="min-w-0 flex-1 truncate">{who}</span>
      <span className="shrink-0 text-muted-foreground text-xs">
        {invite.connected && invite.seatNeeded
          ? "Watching, no Team seat"
          : ACCESS_LABELS[invite.access]}
      </span>
      {invite.peerId === null && (
        <Button
          aria-label="Copy this invite"
          onClick={() => {
            click();
            copyInvite(invite).catch(() => undefined);
          }}
          size="icon-sm"
          title="Copy this invite"
          variant="ghost"
        >
          <Copy />
        </Button>
      )}
      <Button
        aria-label={guestName ? `Remove ${guestName}` : "Remove this invite"}
        onClick={() => {
          click();
          onRemove();
        }}
        size="icon-sm"
        title={guestName ? `Remove ${guestName}` : "Remove this invite"}
        variant="ghost"
      >
        <X />
      </Button>
    </li>
  );
};

/** Host: invites, who is here with them, and the end of the session. */
export const HostSession = ({ session, onClose }: LiveSessionProps) => {
  const peers = useVideoEditor((state) => state.collab?.peers);
  const [access, setAccess] = useState<InviteAccess>("editor");
  const [creating, setCreating] = useState(false);
  const { hostNote } = session;
  const closed = creating || !mayInvite(hostNote);

  const invite = async () => {
    setCreating(true);
    try {
      const created = await session.createInvite(access);
      if (created) {
        await copyInvite(created);
      }
    } catch (error) {
      toast.error("The invite could not be made", {
        description: messageOf(error),
      });
    } finally {
      setCreating(false);
    }
  };

  const nameOf = (peerId: string | null): string | null => {
    const guest = peers?.find((peer) => peer.peerId === peerId);
    return guest ? peerName(guest.user.name) : null;
  };

  return (
    <>
      <CredenzaHeader>
        <CredenzaTitle>Your session is live</CredenzaTitle>
        <CredenzaDescription>
          It ends when you close this recording. Everyone keeps the recording as
          it is then.
        </CredenzaDescription>
      </CredenzaHeader>
      <CredenzaBody className="flex flex-col gap-4">
        {hostNote && (
          <CollabNotice
            onCheck={
              hostNote === "directOnly" ? undefined : () => session.checkSeat()
            }
            text={HOST_NOTE_TEXT[hostNote]}
          />
        )}
        <SegmentedField
          disabled={closed}
          label="The next person"
          onChange={setAccess}
          options={ACCESS_OPTIONS}
          value={access}
        />
        <Button
          disabled={closed}
          onClick={() => {
            click();
            invite().catch(() => undefined);
          }}
          variant="outline"
        >
          <Plus />
          Create and copy an invite
        </Button>
        {session.invites.length > 0 && (
          <ul aria-label="Invites" className="flex flex-col gap-1.5">
            {session.invites.map((entry) => (
              <InviteRow
                guestName={nameOf(entry.peerId)}
                invite={entry}
                key={entry.id}
                onRemove={() => {
                  session.removeInvite(entry.id).catch((error: unknown) => {
                    toast.error("The invite could not be removed", {
                      description: messageOf(error),
                    });
                  });
                }}
              />
            ))}
          </ul>
        )}
        <p className="text-muted-foreground text-xs">
          Each invite lets in one person and holds the network address of this
          computer. Send it only to the person it is for. Editing needs a seat
          in a Team plan; without one they can watch.
        </p>
      </CredenzaBody>
      <CredenzaFooter>
        <Button
          onClick={() => {
            click();
            session.leave().catch(() => undefined);
          }}
          variant="destructive"
        >
          End session
        </Button>
        <Button onClick={onClose}>Done</Button>
      </CredenzaFooter>
    </>
  );
};

/** Guest: what they may do, the connection, and the way out. */
export const GuestSession = ({ session, onClose }: LiveSessionProps) => {
  const status = useVideoEditor((state) =>
    state.collab ? collabStatusText(state.collab) : null
  );
  const { watching } = session;
  return (
    <>
      <CredenzaHeader>
        <CredenzaTitle>You are in a session</CredenzaTitle>
        <CredenzaDescription>
          {session.access === "editor"
            ? "You can edit, and everyone sees your changes at once."
            : "You can watch. Only the host and people who may edit can change the recording."}
        </CredenzaDescription>
      </CredenzaHeader>
      <CredenzaBody className="flex flex-col gap-4">
        <output
          aria-live="polite"
          className="block rounded-2xl bg-muted/50 px-4 py-3 text-sm"
        >
          {status ??
            (watching === "checking"
              ? "Connected to the host. Checking your seat in the Team plan"
              : "Connected to the host")}
        </output>
        {watching && watching !== "checking" && (
          <CollabNotice
            onCheck={() => session.checkSeat()}
            text={WATCH_REASON_TEXT[watching]}
          />
        )}
      </CredenzaBody>
      <CredenzaFooter>
        <Button
          onClick={() => {
            click();
            session.leave().catch(() => undefined);
          }}
          variant="destructive"
        >
          Leave session
        </Button>
        <Button onClick={onClose}>Done</Button>
      </CredenzaFooter>
    </>
  );
};
