import { Button } from "@repo/ui/button";
import {
  CredenzaBody,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Input } from "@repo/ui/input";
import { toast } from "@yusufceng1z/ding-react";
import { TriangleAlert } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { MAX_PEER_NAME_LENGTH } from "@/collab/peer-display";
import { logger } from "@/lib/logger";
import { click } from "@/lib/sounds";
import { SegmentedField } from "@/studio/components/SegmentedField";
import { deepEqual } from "@/studio/lib/history";
import { latestOwnVersion, type OwnVersion } from "@/studio/lib/own-version";
import type { CollabSessionState } from "@/studio/stores/collab-session-store";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";

type Way = "start" | "join";

const NAME_KEY = "backstage-collab-name";

const WAYS = [
  { value: "start", label: "Start a session" },
  { value: "join", label: "Join with a link" },
] as const;

const NOTES: Record<Way, string> = {
  start:
    "Everyone needs a copy of this recording on their own computer, and has to reach yours directly, for example on the same network. The session runs while this recording is open here.",
  join: "Open your copy of the host's recording first. During the session you see and save the host's version. Your own version is kept, and you can bring it back here afterwards.",
};

const storedName = (): string => {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
};

const storeName = (name: string): void => {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // Only a convenience: the name is asked again next time.
  }
};

/** After a session: the way back to the version this person had before it. */
const OwnVersionRow = ({ onBack }: { onBack: () => void }) => {
  const store = useVideoEditorStore();
  const edit = useVideoEditor((state) => state.edit);
  const [version, setVersion] = useState<OwnVersion | null>(null);

  useEffect(() => {
    let cancelled = false;
    latestOwnVersion(store.getState().projectDir)
      .then((latest) => {
        if (!cancelled) {
          setVersion(latest);
        }
      })
      .catch((error: unknown) => {
        logger.warn(
          { err: error },
          "[Collab] No earlier version could be read"
        );
      });
    return () => {
      cancelled = true;
    };
  }, [store]);

  if (!version || deepEqual(version.project.edit, edit)) {
    return null;
  }
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl bg-muted/50 px-4 py-3 text-sm">
      <p className="min-w-0">
        Your version from before the session,{" "}
        {new Date(version.savedAt).toLocaleString()}
      </p>
      <Button
        onClick={() => {
          click();
          store
            .getState()
            .applyEdit(() => version.project.edit, "Bring back my version");
          toast.success("Your version is back", {
            description: "Undo returns to the version of the session.",
          });
          onBack();
        }}
        size="sm"
        variant="outline"
      >
        Bring back
      </Button>
    </div>
  );
};

/** Not in a session: your name, then start one or paste an invite. */
export const CollabSessionSetup = ({
  session,
  onClose,
}: {
  session: CollabSessionState;
  onClose: () => void;
}) => {
  const store = useVideoEditorStore();
  const formId = useId();
  const nameId = useId();
  const linkId = useId();
  const [way, setWay] = useState<Way>("start");
  const [name, setName] = useState(storedName);
  const [link, setLink] = useState("");
  const connecting = session.phase === "connecting";
  const complete =
    name.trim() !== "" && (way === "start" || link.trim() !== "");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (connecting || !complete) {
      return;
    }
    click();
    const ownName = name.trim();
    storeName(ownName);
    store.getState().setPlaying(false);
    const begun =
      way === "start"
        ? session.start(store, ownName)
        : session.join(store, ownName, link.trim());
    begun.catch(() => undefined);
  };

  let action = way === "start" ? "Start session" : "Join session";
  if (connecting) {
    action = way === "start" ? "Starting" : "Joining";
  }

  return (
    <>
      <CredenzaHeader>
        <CredenzaTitle>Edit together</CredenzaTitle>
        <CredenzaDescription>
          Edit this recording with others at the same time, directly between
          your computers.
        </CredenzaDescription>
      </CredenzaHeader>
      <CredenzaBody>
        <form className="flex flex-col gap-4" id={formId} onSubmit={submit}>
          <SegmentedField
            disabled={connecting}
            label="What to do"
            onChange={(value) => {
              session.clearError();
              setWay(value);
            }}
            options={WAYS}
            value={way}
          />
          <div className="flex flex-col gap-1">
            <label className="text-muted-foreground text-xs" htmlFor={nameId}>
              Your name, as the others see it
            </label>
            <Input
              autoComplete="name"
              disabled={connecting}
              id={nameId}
              maxLength={MAX_PEER_NAME_LENGTH}
              onChange={(event) => setName(event.target.value)}
              value={name}
            />
          </div>
          {way === "join" && (
            <div className="flex flex-col gap-1">
              <label className="text-muted-foreground text-xs" htmlFor={linkId}>
                Invite link
              </label>
              <Input
                autoComplete="off"
                disabled={connecting}
                id={linkId}
                onChange={(event) => setLink(event.target.value)}
                placeholder="backstage://join/"
                spellCheck={false}
                value={link}
              />
            </div>
          )}
          <p className="text-muted-foreground text-xs">{NOTES[way]}</p>
          {session.error && (
            <div
              className="flex items-start gap-3 rounded-2xl bg-destructive/10 px-4 py-3 text-sm"
              role="alert"
            >
              <TriangleAlert
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-destructive"
              />
              <p className="min-w-0">{session.error}</p>
            </div>
          )}
          {!connecting && <OwnVersionRow onBack={onClose} />}
        </form>
      </CredenzaBody>
      <CredenzaFooter>
        <Button onClick={onClose} variant="ghost">
          Cancel
        </Button>
        <Button disabled={connecting || !complete} form={formId} type="submit">
          {action}
        </Button>
      </CredenzaFooter>
    </>
  );
};
