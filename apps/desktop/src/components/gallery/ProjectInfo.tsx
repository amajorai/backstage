import { cn } from "@/lib/utils";
import type { ProjectMeta } from "@/stores/project-meta";

const BYTES_PER_MB = 1024 * 1024;

/** Bytes the project takes on disk, loaded on demand for a menu header. */
export async function loadProjectSize(id: string): Promise<number> {
  const { getProjectStorageSize } = await import("@/lib/revision-storage");
  return getProjectStorageSize(id);
}

function sizeLabel(bytes: number | null): string {
  if (bytes === null) return "Calculating size…";
  if (bytes === 0) return "No data stored";
  return `${(bytes / BYTES_PER_MB).toFixed(1)} MB on disk`;
}

interface ProjectInfoProps {
  project: ProjectMeta;
  /** On-disk size in bytes, or null while it loads. */
  sizeBytes: number | null;
  /** How a long name fits: truncated in the small menu, wrapped in the context menu. */
  nameClassName: string;
}

/** Menu header with the project's name, canvas size, dates and size on disk. */
export function ProjectInfo({
  project,
  sizeBytes,
  nameClassName,
}: ProjectInfoProps) {
  return (
    <div className="px-2 py-1.5">
      <p className={cn("font-medium text-sm", nameClassName)}>{project.name}</p>
      {project.canvasWidth && project.canvasHeight && (
        <p className="text-muted-foreground text-xs">
          {project.canvasWidth} × {project.canvasHeight}
        </p>
      )}
      <p className="text-muted-foreground text-xs">
        Updated {new Date(project.updatedAt).toLocaleDateString()}
      </p>
      <p className="text-muted-foreground text-xs">
        Created {new Date(project.createdAt).toLocaleDateString()}
      </p>
      <p className="text-muted-foreground text-xs">{sizeLabel(sizeBytes)}</p>
    </div>
  );
}
