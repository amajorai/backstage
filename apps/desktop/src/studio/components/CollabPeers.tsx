import { Avatar, AvatarFallback, AvatarGroupCount } from "@repo/ui/avatar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  type CollabPerson,
  useCollabPeople,
} from "@/studio/components/collab-peers";
import {
  type EditorCollabView,
  useVideoEditor,
} from "@/studio/stores/video-editor-store";

/** Avatars shown before the rest are counted as "+N". */
const MAX_AVATARS = 4;

/** A short line about the session when it is not simply live, or null. */
export const collabStatusText = (view: EditorCollabView): string | null => {
  switch (view.status) {
    case "connecting":
      return view.role === "host" ? "Waiting for others" : "Joining";
    case "offline":
      return "Offline, changes merge when the host is back";
    case "rejected":
      return view.error ?? "This session runs another version";
    default:
      return null;
  }
};

const nameOf = (person: CollabPerson): string =>
  person.isSelf ? `${person.name} (you)` : person.name;

/**
 * Who is in the collaboration session: an avatar with initials in each
 * person's colour (the colour of their playhead), this user first. Renders
 * nothing without a session.
 */
export const CollabPeers = () => {
  const view = useVideoEditor((state) => state.collab);
  const people = useCollabPeople();
  if (!view) {
    return null;
  }
  const shown = people.slice(0, MAX_AVATARS);
  const hidden = people.length - shown.length;
  const status = collabStatusText(view);
  const names = people.map(nameOf).join(", ");

  return (
    <div className="mr-2 flex items-center gap-2">
      {status && (
        <output
          aria-live="polite"
          className={cn(
            "max-w-56 truncate text-xs",
            view.status === "rejected"
              ? "text-destructive"
              : "text-muted-foreground"
          )}
        >
          {status}
        </output>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <ul
            aria-label={`In this session: ${names}`}
            className="flex select-none -space-x-1.5"
          >
            {shown.map((person) => (
              <li key={person.peerId}>
                <Avatar
                  aria-label={nameOf(person)}
                  className="ring-2 ring-background after:hidden"
                  size="sm"
                >
                  <AvatarFallback
                    className="font-semibold text-[10px]"
                    style={{
                      backgroundColor: person.color,
                      color: person.textColor,
                    }}
                  >
                    {person.initials}
                  </AvatarFallback>
                </Avatar>
              </li>
            ))}
            {hidden > 0 && (
              <li>
                <AvatarGroupCount className="size-6 text-[10px]">
                  +{hidden}
                </AvatarGroupCount>
              </li>
            )}
          </ul>
        </TooltipTrigger>
        <TooltipContent side="bottom">{names}</TooltipContent>
      </Tooltip>
    </div>
  );
};
