import { buttonVariants } from "@repo/ui/button";
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import { useHoldMenu } from "@repo/ui/hooks/use-touch";
import { formatDistanceToNow } from "date-fns";
import { GitBranch, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { SkeletonBox } from "@/components/shared/loading-skeleton";
import {
  coverPosition,
  useAiProjectPreview,
} from "@/hooks/use-ai-project-preview";
import type { AiProjectRecord } from "@/lib/ai-project-storage";
import { click as playClick } from "@/lib/sounds";
import { useAiProjectRunsStore } from "@/stores/use-ai-project-runs-store";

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

/** A session's card as drawn, also used (with no cover) for the skeleton. */
export function SessionCardView({
  project,
  index,
  cover,
  generations,
  generating = false,
  menu,
  onOpen,
}: {
  project: AiProjectRecord;
  /** Its place in the grid, for the order the cards come in on first load. */
  index: number;
  cover: ReactNode;
  generations: number;
  /** True while images are being made in the session. */
  generating?: boolean;
  menu?: ReactNode;
  onOpen: () => void;
}) {
  const hold = useHoldMenu();
  return (
    <div
      {...hold}
      className="bs-session-card bs-card-in bs-card-lift group relative pointer-coarse:select-none"
      style={{ "--bs-card-i": index } as CSSProperties}
    >
      <button
        className="flex w-full cursor-pointer flex-col gap-2 rounded-2xl p-2 text-left outline-none transition-colors hover:bg-(--bs-option) focus-visible:ring-2 focus-visible:ring-ring/50"
        onClick={() => {
          playClick();
          onOpen();
        }}
        type="button"
      >
        <span className="relative block aspect-video w-full overflow-hidden rounded-xl bg-(--bs-option)">
          {cover}
          {generations > 1 && (
            <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 font-medium text-[11px] text-white tabular-nums">
              <GitBranch aria-hidden="true" className="size-3" />
              {generations}
            </span>
          )}
          {generating && (
            <span className="absolute right-1.5 bottom-1.5 rounded-md bg-black/60 px-1.5 py-0.5 font-medium text-[11px] text-white">
              Generating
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
      {menu}
    </div>
  );
}

/** A saved session in the grid, with its cover and its Rename and Delete menu. */
export function SessionCard({
  project,
  index,
  onOpen,
  onRename,
  onDelete,
}: {
  project: AiProjectRecord;
  index: number;
  onOpen: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const preview = useAiProjectPreview(project.id, project.updatedAt);
  const generating = useAiProjectRunsStore((s) => project.id in s.runs);

  let cover: ReactNode = <SkeletonBox height="100%" radius={0} width="100%" />;
  if (preview?.image) {
    cover = (
      // biome-ignore lint/performance/noImgElement: a local generated image, in a Vite app with no image optimiser.
      <img
        alt=""
        className="bs-session-thumb size-full object-cover"
        draggable={false}
        height={180}
        src={preview.image}
        width={320}
      />
    );
  } else if (preview) {
    cover = <SessionCover projectId={project.id} prompt={preview.prompt} />;
  }

  return (
    <SessionCardView
      cover={cover}
      generating={generating}
      generations={preview?.generations ?? 0}
      index={index}
      menu={
        <DropDrawer>
          <DropDrawerTrigger
            aria-label={`More for ${project.name}`}
            className={`${buttonVariants({ variant: "secondary", size: "icon-sm" })} absolute top-3.5 right-3.5 opacity-0 pointer-coarse:opacity-100 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 data-[popup-open]:opacity-100`}
          >
            <MoreHorizontal className="size-3.5" />
          </DropDrawerTrigger>
          <DropDrawerContent align="end">
            <DropDrawerItem
              onClick={() => {
                playClick();
                onRename();
              }}
            >
              <Pencil className="mr-2 size-3.5" />
              Rename
            </DropDrawerItem>
            <DropDrawerItem
              className="text-destructive focus:text-destructive"
              onClick={() => {
                playClick();
                onDelete();
              }}
            >
              <Trash2 className="mr-2 size-3.5" />
              Delete
            </DropDrawerItem>
          </DropDrawerContent>
        </DropDrawer>
      }
      onOpen={onOpen}
      project={project}
    />
  );
}
