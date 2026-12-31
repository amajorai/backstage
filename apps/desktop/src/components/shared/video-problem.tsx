import { TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

interface VideoProblemProps {
  title: string;
  /** Why, in one sentence. */
  detail: string;
  /** Classes for its place: over the picture, or instead of it. */
  className?: string;
}

/** Says, where a video would show, that it cannot. Read out when it appears. */
export function VideoProblem({ title, detail, className }: VideoProblemProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 p-6 text-center",
        className
      )}
      role="alert"
    >
      <TriangleAlert aria-hidden="true" className="size-6 text-destructive" />
      <p className="font-medium text-sm">{title}</p>
      <p className="max-w-sm text-muted-foreground text-xs">{detail}</p>
    </div>
  );
}
