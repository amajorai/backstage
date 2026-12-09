import { Button, buttonVariants } from "@repo/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@repo/ui/dropdown-menu";
import { formatDistanceToNow } from "date-fns";
import { GitBranch, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
import { EmptyState } from "@/components/gallery/EmptyState";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import {
  coverPosition,
  useAiProjectPreview,
} from "@/hooks/use-ai-project-preview";
import { useCardsIntro } from "@/hooks/use-cards-intro";
import type { AiProjectRecord } from "@/lib/ai-project-storage";
import * as sounds from "@/lib/sounds";
import { useAiProjectStore } from "@/stores/use-ai-project-store";

interface AiProjectsGalleryProps {
  onOpenProject: (id: string) => void;
}

/**
 * The cover of a session that has no saved image yet. It opens on its own
 * stretch of the 2026 accent gradient, read from the session id, which drifts
 * slowly, and shows the newest prompt written in it. A session without any
 * prompt shows how it will branch and what to do next.
 */
function SessionCover({
  projectId,
  prompt,
}: {
  projectId: string;
  prompt: string | null;
}) {
  return (
    <span
      className="bs-session-cover flex size-full flex-col justify-between p-3"
      style={
        { "--bs-cover-x": `${coverPosition(projectId)}%` } as CSSProperties
      }
    >
      <svg
        aria-hidden="true"
        className="h-8 w-auto self-start opacity-75"
        fill="none"
        viewBox="0 0 120 64"
      >
        <path
          d="M40 32h14c6 0 6-17 12-17h8M54 32c6 0 6 17 12 17h8"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="5"
        />
        <rect fill="currentColor" height="24" rx="6" width="36" x="4" y="20" />
        <rect fill="currentColor" height="20" rx="5" width="30" x="76" y="5" />
        <rect fill="currentColor" height="20" rx="5" width="30" x="76" y="39" />
      </svg>
      {prompt ? (
        <span className="line-clamp-3 font-semibold text-sm leading-snug">
          &ldquo;{prompt}&rdquo;
        </span>
      ) : (
        <span className="font-semibold text-sm leading-snug">
          Open it and write the first prompt
        </span>
      )}
    </span>
  );
}

function SessionCard({
  project,
  index,
  onOpen,
  onDelete,
}: {
  project: AiProjectRecord;
  /** Its place in the grid, for the order the cards come in on first load. */
  index: number;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const preview = useAiProjectPreview(project.id, project.updatedAt);
  const generations = preview?.generations ?? 0;

  return (
    <div
      className="bs-session-card bs-card-in bs-card-lift group relative"
      style={{ "--bs-card-i": index } as CSSProperties}
    >
      <button
        className="flex w-full cursor-pointer flex-col gap-2 rounded-2xl p-2 text-left outline-none transition-colors hover:bg-(--bs-option) focus-visible:ring-2 focus-visible:ring-ring/50"
        onClick={() => {
          sounds.click();
          onOpen();
        }}
        type="button"
      >
        <span className="relative block aspect-video w-full overflow-hidden rounded-xl bg-(--bs-option)">
          {preview?.image ? (
            <img
              alt=""
              className="bs-session-thumb size-full object-cover"
              draggable={false}
              src={preview.image}
            />
          ) : null}
          {preview && !preview.image ? (
            <SessionCover projectId={project.id} prompt={preview.prompt} />
          ) : null}
          {generations > 1 && (
            <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 font-medium text-[11px] text-white tabular-nums">
              <GitBranch aria-hidden="true" className="size-3" />
              {generations}
            </span>
          )}
        </span>
        <span className="block min-w-0 px-1 pb-0.5">
          <span className="block truncate font-medium text-sm">
            {project.name}
          </span>
          <span className="mt-0.5 block text-muted-foreground text-xs">
            {formatDistanceToNow(project.updatedAt, { addSuffix: true })}
          </span>
        </span>
      </button>

      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`More for ${project.name}`}
          className={`${buttonVariants({ variant: "secondary", size: "icon-sm" })} absolute top-3.5 right-3.5 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 data-[popup-open]:opacity-100`}
        >
          <MoreHorizontal className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            className="text-destructive focus:text-destructive"
            onClick={() => {
              sounds.click();
              onDelete();
            }}
          >
            <Trash2 className="mr-2 size-3.5" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function AiProjectsGallery({ onOpenProject }: AiProjectsGalleryProps) {
  const { projects, isLoaded, load, createProject, removeProject } =
    useAiProjectStore();
  const [deleteTarget, setDeleteTarget] = useState<AiProjectRecord | null>(
    null
  );
  const cardsIntro = useCardsIntro(isLoaded && projects.length > 0);

  useEffect(() => {
    if (!isLoaded) {
      load();
    }
  }, [isLoaded, load]);

  const handleNew = async () => {
    const id = await createProject();
    onOpenProject(id);
  };

  if (!isLoaded) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="bs-delayed-spinner size-5 rounded-full border-2 border-muted-foreground/40 border-t-transparent" />
      </div>
    );
  }

  if (projects.length === 0) {
    return (
      <EmptyState
        action={{
          icon: <Plus className="size-4" />,
          label: "New session",
          onClick: handleNew,
        }}
        description="Generate an image, then branch it into versions and keep the ones you like."
        icon={<GitBranch className="size-10" />}
        title="No AI sessions yet"
      />
    );
  }

  return (
    <div className="bs-under-header h-full overflow-y-auto px-5 pb-6">
      <div className="flex items-center justify-between gap-3 pt-6 pb-3">
        <h1 className="flex items-baseline gap-2 font-semibold text-lg">
          AI sessions
          <span className="font-normal text-muted-foreground text-sm tabular-nums">
            {projects.length}
          </span>
        </h1>
        <Button
          onClick={() => {
            sounds.click();
            handleNew();
          }}
          size="sm"
        >
          <Plus className="mr-1.5 size-3.5" />
          New session
        </Button>
      </div>

      <div
        className="-mx-2 grid grid-cols-2 gap-x-1 gap-y-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
        data-cards-intro={cardsIntro ? "true" : undefined}
      >
        {projects.map((project, index) => (
          <SessionCard
            index={index}
            key={project.id}
            onDelete={() => setDeleteTarget(project)}
            onOpen={() => onOpenProject(project.id)}
            project={project}
          />
        ))}
      </div>

      <ConfirmDialog
        confirmLabel="Delete"
        description="The session and every image generated in it are deleted. This cannot be undone."
        onConfirm={() => {
          if (deleteTarget) {
            removeProject(deleteTarget.id);
          }
          setDeleteTarget(null);
        }}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        open={deleteTarget !== null}
        title={`Delete "${deleteTarget?.name ?? ""}"?`}
        tone="destructive-soft"
      />
    </div>
  );
}
