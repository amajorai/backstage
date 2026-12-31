import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaAction,
  CredenzaCancel,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { toast } from "@yusufceng1z/ding-react";
import { Clock, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { ScrollFadeEffect } from "@/components/scroll-fade-effect";
import { useTimeZone } from "@/hooks/use-time-zone";
import { messageOf } from "@/lib/error-message";
import { replacePages } from "@/lib/load-editor-project";
import * as sounds from "@/lib/sounds";
import { formatInTimeZone } from "@/lib/time-zone";
import { cn } from "@/lib/utils";
import { useEditorStoreApi } from "@/stores/editor-store-context";
import { useRevisionStore } from "@/stores/use-revision-store";

interface RevisionPanelProps {
  projectId: string;
  onRestored: () => void;
}

export function RevisionPanel({ projectId, onRestored }: RevisionPanelProps) {
  const editorStore = useEditorStoreApi();
  const timeZone = useTimeZone();
  const {
    revisions: allRevisions,
    isLoading,
    restoreRevision,
    deleteRevision,
  } = useRevisionStore();
  // The store holds the revisions of every image tab that loaded them
  const revisions = allRevisions.filter((r) => r.projectId === projectId);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);

  const handleRestore = async (revId: string) => {
    const revision = await restoreRevision(revId, projectId);
    if (!revision) {
      toast.error("Failed to load revision");
      return;
    }
    // Undo goes back to the work from before the restore
    replacePages(editorStore, revision, "Restore revision");
    toast.success("Revision restored");
    onRestored();
  };

  const handleDelete = async (revId: string) => {
    try {
      await deleteRevision(revId, projectId);
      toast.success("Revision deleted");
    } catch (error) {
      toast.error("Failed to delete revision", {
        description: messageOf(error),
      });
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center p-4 text-neutral-500 text-xs">
        Loading…
      </div>
    );
  }

  if (revisions.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-neutral-500">
        <Clock size={24} />
        <p className="text-center text-xs">
          No saved revisions yet. Save your project to create a checkpoint.
        </p>
      </div>
    );
  }

  return (
    <>
      <ScrollFadeEffect className="flex flex-1 flex-col p-1.5">
        <div className="flex flex-col gap-1">
          {revisions.map((rev, i) => {
            const isLatest = i === 0;
            return (
              <div
                className={cn(
                  "group flex cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-xs transition-colors",
                  isLatest
                    ? "bg-primary/20 font-medium text-primary"
                    : "text-neutral-300 hover:bg-neutral-700/50"
                )}
                key={rev.id}
              >
                <Clock
                  className={cn(
                    "shrink-0",
                    isLatest ? "text-primary" : "text-primary/50"
                  )}
                  size={11}
                />
                <div className="min-w-0 flex-1">
                  {/* `rev.name` is the same moment, written once in the zone of
                      that day, so the time is made from the moment itself. */}
                  <p className="truncate">
                    {formatInTimeZone(rev.createdAt, timeZone)}
                  </p>
                </div>
                {isLatest && (
                  <span className="shrink-0 text-[10px] text-primary/70">
                    latest
                  </span>
                )}
                <div className="flex shrink-0 gap-0.5 opacity-0 pointer-coarse:opacity-100 transition-opacity group-hover:opacity-100">
                  <Button
                    className="h-5 w-5 text-primary/70 hover:bg-transparent hover:text-primary"
                    onClick={() => {
                      sounds.click();
                      setConfirmRestoreId(rev.id);
                    }}
                    size="icon"
                    title="Restore this revision"
                    type="button"
                    variant="ghost"
                  >
                    <RotateCcw size={10} />
                  </Button>
                  <Button
                    className="h-5 w-5 text-neutral-400 hover:bg-transparent hover:text-red-400"
                    onClick={() => {
                      sounds.delete_();
                      setConfirmDeleteId(rev.id);
                    }}
                    size="icon"
                    title="Delete this revision"
                    type="button"
                    variant="ghost"
                  >
                    <Trash2 size={10} />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </ScrollFadeEffect>

      <Credenza
        onOpenChange={(open) => !open && setConfirmRestoreId(null)}
        open={!!confirmRestoreId}
        variant="alert"
      >
        <CredenzaContent>
          <CredenzaHeader>
            <CredenzaTitle>Restore Revision</CredenzaTitle>
            <CredenzaDescription>
              The canvas is replaced with this revision, and Undo brings back
              your current work, unsaved changes included.
            </CredenzaDescription>
          </CredenzaHeader>
          <CredenzaFooter>
            <CredenzaCancel onClick={() => sounds.click()}>
              Cancel
            </CredenzaCancel>
            <CredenzaAction
              onClick={() => {
                sounds.success();
                if (confirmRestoreId) handleRestore(confirmRestoreId);
                setConfirmRestoreId(null);
              }}
            >
              Restore
            </CredenzaAction>
          </CredenzaFooter>
        </CredenzaContent>
      </Credenza>

      <Credenza
        onOpenChange={(open) => !open && setConfirmDeleteId(null)}
        open={!!confirmDeleteId}
        variant="alert"
      >
        <CredenzaContent>
          <CredenzaHeader>
            <CredenzaTitle>Delete Revision</CredenzaTitle>
            <CredenzaDescription>
              Permanently delete this revision checkpoint? This cannot be
              undone.
            </CredenzaDescription>
          </CredenzaHeader>
          <CredenzaFooter>
            <CredenzaCancel onClick={() => sounds.click()}>
              Cancel
            </CredenzaCancel>
            <CredenzaAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                sounds.delete_();
                if (confirmDeleteId) handleDelete(confirmDeleteId);
                setConfirmDeleteId(null);
              }}
            >
              Delete
            </CredenzaAction>
          </CredenzaFooter>
        </CredenzaContent>
      </Credenza>
    </>
  );
}
