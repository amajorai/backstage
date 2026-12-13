import { buttonVariants } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import { toast } from "@yusufceng1z/ding-react";
import { Check, Pencil, X } from "lucide-react";
import { useRef, useState } from "react";
import { isComposing } from "@/lib/shortcut-match";
import { click as playClick } from "@/lib/sounds";
import { useAiProjectStore } from "@/stores/use-ai-project-store";

/** A session's name, renamed in place. Enter or leaving saves, Esc cancels. */
export function SessionTitle({
  projectId,
  name,
}: {
  projectId: string;
  name: string;
}) {
  const [isRenaming, setIsRenaming] = useState(false);
  const [value, setValue] = useState("");
  // Set once the edit has ended, so the blur that follows a save or a
  // cancel does not save (again).
  const ended = useRef(false);

  const start = () => {
    playClick();
    ended.current = false;
    setValue(name);
    setIsRenaming(true);
  };

  const finish = async (save: boolean) => {
    if (ended.current) {
      return;
    }
    ended.current = true;
    setIsRenaming(false);
    const trimmed = value.trim();
    if (!(save && trimmed) || trimmed === name) {
      return;
    }
    try {
      await useAiProjectStore.getState().renameProject(projectId, trimmed);
    } catch {
      toast.error("The session could not be renamed");
    }
  };

  if (!isRenaming) {
    return (
      <button
        className="group flex min-w-0 items-center gap-1.5 font-medium text-sm hover:text-foreground/80"
        onClick={start}
        title="Rename"
        type="button"
      >
        <span className="truncate">{name}</span>
        <Pencil className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-60 group-focus-visible:opacity-60" />
      </button>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <Input
        aria-label="Session name"
        autoFocus
        className="h-7 max-w-64 text-sm"
        maxLength={120}
        onBlur={() => finish(true)}
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (isComposing(e)) {
            return;
          }
          if (e.key === "Enter") {
            finish(true);
          }
          if (e.key === "Escape") {
            e.stopPropagation();
            finish(false);
          }
        }}
        value={value}
      />
      <button
        aria-label="Save name"
        className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        // Before the input's blur, so the click is not lost to it.
        onClick={() => finish(true)}
        onMouseDown={(e) => e.preventDefault()}
        type="button"
      >
        <Check className="size-3.5" />
      </button>
      <button
        aria-label="Cancel"
        className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        onClick={() => finish(false)}
        onMouseDown={(e) => e.preventDefault()}
        type="button"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
