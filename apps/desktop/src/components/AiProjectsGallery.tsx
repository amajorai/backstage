import { Button } from "@repo/ui/button";
import { GitBranch, Plus, RotateCcw, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { sileo } from "sileo";
import {
  SessionCard,
  SessionCardView,
} from "@/components/ai-project/session-card";
import { EmptyState } from "@/components/gallery/EmptyState";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { ExperimentalPill } from "@/components/shared/experimental-pill";
import { Skeleton } from "@/components/shared/loading-skeleton";
import { NameInputDialog } from "@/components/shared/NameInputDialog";
import { useCardsIntro } from "@/hooks/use-cards-intro";
import type { AiProjectRecord } from "@/lib/ai-project-storage";
import * as sounds from "@/lib/sounds";
import { useAiProjectRunsStore } from "@/stores/use-ai-project-runs-store";
import { useAiProjectStore } from "@/stores/use-ai-project-store";

interface AiProjectsGalleryProps {
  onOpenProject: (id: string) => void;
}

/** The page's header: title, count and the new session button. */
function GalleryHeader({
  count,
  creating,
  onNew,
}: {
  count: number;
  creating: boolean;
  onNew: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 pt-6 pb-3">
      <h1 className="flex items-baseline gap-2 font-semibold text-lg">
        AI sessions
        <span className="font-normal text-muted-foreground text-sm tabular-nums">
          {count}
        </span>
        <ExperimentalPill className="self-center" page="ai-projects" />
      </h1>
      <Button
        disabled={creating}
        onClick={() => {
          sounds.click();
          onNew();
        }}
        size="sm"
      >
        <Plus className="mr-1.5 size-3.5" />
        New session
      </Button>
    </div>
  );
}

const GRID =
  "-mx-2 grid grid-cols-2 gap-x-1 gap-y-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5";

/** Layout stand-ins for the skeleton; never shown as content. */
const SAMPLE_SESSIONS: AiProjectRecord[] = [
  "Launch thumbnail ideas",
  "Podcast cover",
  "Channel banner",
  "Shorts covers",
].map((name, i) => ({
  id: `sample-${i}`,
  name,
  createdAt: 0,
  updatedAt: Date.now(),
}));

export function AiProjectsGallery({ onOpenProject }: AiProjectsGalleryProps) {
  const {
    projects,
    isLoaded,
    loadError,
    load,
    createProject,
    renameProject,
    removeProject,
  } = useAiProjectStore();
  const [deleteTarget, setDeleteTarget] = useState<AiProjectRecord | null>(
    null
  );
  const [renameTarget, setRenameTarget] = useState<AiProjectRecord | null>(
    null
  );
  const [renameValue, setRenameValue] = useState("");
  const [creating, setCreating] = useState(false);
  const cardsIntro = useCardsIntro(isLoaded && projects.length > 0);

  useEffect(() => {
    if (!isLoaded) {
      load();
    }
  }, [isLoaded, load]);

  const handleNew = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const id = await createProject();
      onOpenProject(id);
    } catch {
      sileo.error({ title: "The session could not be created" });
    } finally {
      setCreating(false);
    }
  };

  const handleRename = async (project: AiProjectRecord, name: string) => {
    if (name === project.name) {
      return;
    }
    try {
      await renameProject(project.id, name);
    } catch {
      sileo.error({ title: `"${project.name}" could not be renamed` });
    }
  };

  const handleDelete = async (project: AiProjectRecord) => {
    // Images still on their way have nowhere to go once the session is gone.
    useAiProjectRunsStore.getState().stop(project.id);
    try {
      await removeProject(project.id);
    } catch {
      sileo.error({ title: `"${project.name}" could not be deleted` });
    }
  };

  if (loadError && !isLoaded) {
    return (
      <EmptyState
        action={{
          icon: <RotateCcw className="size-4" />,
          label: "Try again",
          onClick: load,
        }}
        badge={<ExperimentalPill page="ai-projects" />}
        description={loadError}
        icon={<TriangleAlert className="size-10" />}
        title="Your AI sessions could not be read"
      />
    );
  }

  if (!isLoaded) {
    return (
      <div className="bs-under-header h-full overflow-hidden px-5 pb-6">
        <Skeleton label="Loading your AI sessions" loading>
          <GalleryHeader count={0} creating onNew={() => undefined} />
          <div className={GRID}>
            {SAMPLE_SESSIONS.map((project, index) => (
              <SessionCardView
                cover={null}
                generations={0}
                index={index}
                key={project.id}
                onOpen={() => undefined}
                project={project}
              />
            ))}
          </div>
        </Skeleton>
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
        badge={<ExperimentalPill page="ai-projects" />}
        description="Generate an image, then branch it into versions and keep the ones you like."
        icon={<GitBranch className="size-10" />}
        title="No AI sessions yet"
      />
    );
  }

  return (
    <div className="bs-under-header h-full overflow-y-auto px-5 pb-6">
      <GalleryHeader
        count={projects.length}
        creating={creating}
        onNew={handleNew}
      />

      <div className={GRID} data-cards-intro={cardsIntro ? "true" : undefined}>
        {projects.map((project, index) => (
          <SessionCard
            index={index}
            key={project.id}
            onDelete={() => setDeleteTarget(project)}
            onOpen={() => onOpenProject(project.id)}
            onRename={() => {
              setRenameValue(project.name);
              setRenameTarget(project);
            }}
            project={project}
          />
        ))}
      </div>

      <NameInputDialog
        autoFocus
        onOpenChange={(open) => !open && setRenameTarget(null)}
        onSubmit={(name) => {
          if (renameTarget) {
            handleRename(renameTarget, name);
          }
          setRenameTarget(null);
        }}
        onValueChange={setRenameValue}
        open={renameTarget !== null}
        placeholder="Session name"
        submitLabel="Rename"
        title="Rename session"
        value={renameValue}
      />

      <ConfirmDialog
        confirmLabel="Delete"
        description="The session and every image generated in it are deleted. This cannot be undone."
        onConfirm={() => {
          if (deleteTarget) {
            handleDelete(deleteTarget);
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
