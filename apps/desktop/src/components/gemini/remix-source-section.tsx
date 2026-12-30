// The thumbnail a remix starts from.
import { Label } from "@repo/ui/label";
import { SkeletonBox } from "@/components/shared/loading-skeleton";

interface RemixSourceSectionProps {
  dataUrl: string | null;
  isLoading: boolean;
  title: string | undefined;
}

export function RemixSourceSection({
  dataUrl,
  isLoading,
  title,
}: RemixSourceSectionProps) {
  return (
    <div className="flex flex-col gap-2">
      <Label className="text-xs">Remix Source</Label>
      <div className="relative overflow-hidden rounded-md border border-border bg-muted">
        {isLoading && (
          <SkeletonBox
            className="aspect-video"
            height="auto"
            radius={0}
            width="100%"
          />
        )}
        {!isLoading && dataUrl && (
          // biome-ignore lint/performance/noImgElement: the remixed thumbnail as data, in a Vite app with no image optimiser.
          <img
            alt="Remix source"
            className="aspect-video w-full object-cover"
            draggable={false}
            height={180}
            src={dataUrl}
            width={320}
          />
        )}
        {title && (
          <p className="truncate p-1.5 text-[10px] text-muted-foreground">
            {title}
          </p>
        )}
      </div>
    </div>
  );
}
