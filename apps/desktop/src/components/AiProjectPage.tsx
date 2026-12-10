import { buttonVariants } from "@repo/ui/button";
import { ArrowLeft, GitBranch, RotateCcw, SearchX } from "lucide-react";
import { type ReactNode, useCallback, useEffect } from "react";
import { sileo } from "sileo";
import { SessionCanvas } from "@/components/ai-project/session-canvas";
import { SessionComposer } from "@/components/ai-project/session-composer";
import { SessionSourceCard } from "@/components/ai-project/session-source-card";
import { SessionTitle } from "@/components/ai-project/session-title";
import { EmptyState } from "@/components/gallery/EmptyState";
import { ExperimentalPill } from "@/components/shared/experimental-pill";
import { SkeletonBox } from "@/components/shared/loading-skeleton";
import { useSessionImages } from "@/hooks/use-session-images";
import { branchSourceFor, pickedImageIndex } from "@/lib/ai-project-generate";
import * as sounds from "@/lib/sounds";
import { useAiProjectStore } from "@/stores/use-ai-project-store";
import { useGalleryStore } from "@/stores/use-gallery-store";

interface AiProjectPageProps {
  projectId: string;
  onClose: () => void;
  onSettings: () => void;
}

/** One AI session: its tree of generations and the panel that adds to it. */
export function AiProjectPage({
  projectId,
  onClose,
  onSettings,
}: AiProjectPageProps) {
  const project = useAiProjectStore((s) =>
    s.projects.find((p) => p.id === projectId)
  );
  const isLoaded = useAiProjectStore((s) => s.isLoaded);
  const loadError = useAiProjectStore((s) => s.loadError);
  const graph = useAiProjectStore((s) =>
    s.openProjectId === projectId ? s.openGraph : null
  );
  const openError = useAiProjectStore((s) =>
    s.openProjectId === projectId ? s.openError : null
  );
  const { load, openProject, closeProject, setActiveNode } =
    useAiProjectStore.getState();
  const images = useSessionImages(projectId, graph);

  useEffect(() => {
    if (!useAiProjectStore.getState().isLoaded) {
      load();
    }
  }, [load]);

  useEffect(() => {
    openProject(projectId);
    return () => closeProject();
  }, [projectId, openProject, closeProject]);

  const pick = useCallback(
    (nodeId: string | null, imageIndex = 0) => {
      sounds.click();
      setActiveNode(nodeId, imageIndex).catch(() =>
        sileo.error({ title: "The session could not be saved" })
      );
    },
    [setActiveNode]
  );

  const saveToGallery = useCallback(
    async (image: string) => {
      try {
        await useGalleryStore
          .getState()
          .addThumbnail(image, project?.name ?? "AI session");
        sileo.success({ title: "Saved to the gallery" });
      } catch {
        sileo.error({ title: "The image could not be saved to the gallery" });
      }
    },
    [project?.name]
  );

  const back = (
    <button
      aria-label="Back to sessions"
      className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
      onClick={() => {
        sounds.click();
        onClose();
      }}
      type="button"
    >
      <ArrowLeft className="size-4" />
    </button>
  );

  if (isLoaded && !project) {
    return (
      <EmptyState
        action={{ label: "Back to sessions", onClick: onClose }}
        badge={<ExperimentalPill page="ai-projects" />}
        description="It was deleted, so there is nothing to show."
        icon={<SearchX className="size-10" />}
        title="This session is gone"
      />
    );
  }

  let title: ReactNode = (
    <SkeletonBox height="1rem" radius="0.25rem" width="10rem" />
  );
  if (project) {
    title = <SessionTitle name={project.name} projectId={projectId} />;
  } else if (loadError) {
    title = <span className="font-medium text-sm">AI session</span>;
  }

  const header = (
    <div className="flex h-11 shrink-0 items-center gap-2 px-3">
      {back}
      {title}
      <ExperimentalPill page="ai-projects" />
    </div>
  );

  if (openError) {
    // The header stays, so the way back to the list is where it always is.
    return (
      <div className="bs-header-pad flex h-full min-w-0 flex-col">
        {header}
        <EmptyState
          action={{
            icon: <RotateCcw className="size-4" />,
            label: "Try again",
            onClick: () => openProject(projectId),
          }}
          className="h-auto min-h-0 flex-1 px-6 text-center"
          description={openError}
          icon={<SearchX className="size-10" />}
          title="This session could not be opened"
        />
      </div>
    );
  }

  const activeNode =
    graph?.nodes.find((n) => n.id === graph.activeNodeId) ?? null;
  const activeImages = activeNode ? images.get(activeNode.id) : undefined;
  const imageIndex = graph ? pickedImageIndex(graph) : 0;
  const source = branchSourceFor(
    activeNode?.id ?? null,
    imageIndex,
    activeImages
  );

  let canvas: ReactNode = <SkeletonBox height="100%" radius={0} width="100%" />;
  if (graph && graph.nodes.length === 0) {
    canvas = (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-muted-foreground">
        <GitBranch className="size-10 opacity-30" />
        <p className="text-sm">
          Generate your first image to start the session tree.
        </p>
      </div>
    );
  } else if (graph) {
    canvas = <SessionCanvas graph={graph} images={images} onPick={pick} />;
  }

  return (
    <div className="bs-header-pad flex h-full min-w-0 flex-col">
      {header}

      <div className="flex min-h-0 flex-1">
        <div className="relative min-h-0 min-w-0 flex-1 border-border border-r">
          {canvas}
        </div>

        <aside className="flex w-[clamp(17rem,32%,26rem)] shrink-0 flex-col gap-4 overflow-y-auto overflow-x-hidden p-4">
          {graph ? (
            <>
              <SessionSourceCard
                imageIndex={imageIndex}
                images={activeImages}
                isFirst={graph.nodes.length === 0}
                node={activeNode}
                onNewTree={() => pick(null)}
                onPick={(index) => activeNode && pick(activeNode.id, index)}
                onSaveToGallery={saveToGallery}
              />
              <SessionComposer
                onSettings={onSettings}
                projectId={projectId}
                source={source}
                sourceMissing={
                  activeNode !== null &&
                  activeImages !== undefined &&
                  source === null
                }
                sourceReady={activeNode === null || source !== null}
              />
            </>
          ) : (
            <>
              <SkeletonBox
                className="aspect-video"
                height="auto"
                radius="0.5rem"
                width="100%"
              />
              <SkeletonBox height="6rem" radius="0.5rem" width="100%" />
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
