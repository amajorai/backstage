import { Handle, type Node, type NodeProps, Position } from "@xyflow/react";
import { GitBranch, ImageOff } from "lucide-react";
import { SkeletonBox } from "@/components/shared/loading-skeleton";
import { useTimeZone } from "@/hooks/use-time-zone";
import type { AiGenerationNode } from "@/lib/ai-project-storage";
import { formatInTimeZone } from "@/lib/time-zone";
import { cn } from "@/lib/utils";

/** The most images a node shows; the rest are in the side panel. */
const SHOWN = 4;

// React Flow wants node data to be a string-keyed record.
export interface SessionNodeData extends Record<string, unknown> {
  node: AiGenerationNode;
  /** Undefined while they load; a null entry is a missing file. */
  images: (string | null)[] | undefined;
  /** The picked image when this is the generation branched from, else null. */
  pickedIndex: number | null;
  onPick: (imageIndex: number) => void;
}

export type SessionFlowNode = Node<SessionNodeData, "generation">;

const label = (node: AiGenerationNode): string =>
  (node.prompt || node.autoPrompt).trim();

function Tile({
  url,
  index,
  picked,
  more,
  onPick,
}: {
  url: string | null;
  index: number;
  picked: boolean;
  /** Images not shown, counted on the last tile. */
  more: number;
  onPick: (index: number) => void;
}) {
  return (
    <button
      aria-label={`Branch from image ${index + 1}`}
      aria-pressed={picked}
      className={cn(
        "relative block aspect-video w-full overflow-hidden rounded-md bg-muted outline-none ring-offset-1 ring-offset-background transition-shadow focus-visible:ring-2 focus-visible:ring-ring",
        picked && "ring-2 ring-primary"
      )}
      disabled={url === null}
      onClick={(event) => {
        event.stopPropagation();
        onPick(index);
      }}
      type="button"
    >
      {url ? (
        // biome-ignore lint/performance/noImgElement: a local generated image, in a Vite app with no image optimiser.
        <img
          alt=""
          className="size-full object-cover"
          draggable={false}
          height={58}
          src={url}
          width={103}
        />
      ) : (
        <span
          className="flex size-full items-center justify-center text-muted-foreground"
          title="This image's file is missing"
        >
          <ImageOff className="size-4" />
        </span>
      )}
      {more > 0 && (
        <span className="absolute inset-0 flex items-center justify-center bg-black/55 font-medium text-sm text-white">
          +{more}
        </span>
      )}
    </button>
  );
}

/** One generation in the tree: its images, prompt and time. */
export function SessionNode({ data }: NodeProps<SessionFlowNode>) {
  const { node, images, pickedIndex, onPick } = data;
  const timeZone = useTimeZone();
  const isActive = pickedIndex !== null;
  const shown = Math.min(node.imageCount, SHOWN);
  const prompt = label(node);

  return (
    <div
      className={cn(
        "w-[220px] cursor-pointer rounded-xl border-2 bg-background p-2 shadow-md transition-[border-color,box-shadow] hover:shadow-lg",
        isActive ? "border-primary" : "border-border"
      )}
    >
      <Handle
        className="!opacity-0"
        isConnectable={false}
        position={Position.Top}
        type="target"
      />
      {node.imageCount === 0 ? (
        <p className="flex aspect-video items-center justify-center rounded-md bg-muted text-muted-foreground text-xs">
          No image came back
        </p>
      ) : (
        <div className={cn("grid gap-1", shown > 1 && "grid-cols-2")}>
          {Array.from({ length: shown }, (_, index) => ({
            id: `${node.id}_${index}`,
            index,
          })).map(({ id, index: i }) =>
            images ? (
              <Tile
                index={i}
                key={id}
                more={i === shown - 1 ? node.imageCount - shown : 0}
                onPick={onPick}
                picked={pickedIndex === i}
                url={images[i] ?? null}
              />
            ) : (
              <SkeletonBox
                className="aspect-video"
                height="auto"
                key={id}
                radius="0.375rem"
                width="100%"
              />
            )
          )}
        </div>
      )}
      {prompt && (
        <p className="mt-1.5 line-clamp-2 break-words text-[11px] text-muted-foreground leading-snug">
          {prompt}
        </p>
      )}
      <p className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground/70">
        {formatInTimeZone(node.timestamp, timeZone, {
          dateStyle: "short",
          timeStyle: "short",
        })}
        {isActive && (
          <span className="ml-auto flex items-center gap-1 text-primary">
            <GitBranch className="size-2.5" />
            Branching from here
          </span>
        )}
      </p>
      <Handle
        className="!opacity-0"
        isConnectable={false}
        position={Position.Bottom}
        type="source"
      />
    </div>
  );
}
