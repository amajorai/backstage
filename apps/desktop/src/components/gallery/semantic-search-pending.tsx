import { SkeletonBox } from "@/components/shared/loading-skeleton";
import { cn } from "@/lib/utils";

/** Cards drawn while the first answer of a semantic search is on its way. */
const PENDING_CARDS = 8;

/**
 * The gallery grid while a semantic search has no answer yet: card-shaped
 * Skullet blocks in the same columns as the real grid, so the results land
 * where the blocks were.
 */
export function SemanticSearchPending({
  gridClassName,
}: {
  gridClassName: string;
}) {
  return (
    <output
      aria-busy="true"
      aria-label="Searching projects"
      className="block h-full overflow-hidden"
    >
      <div className={cn("grid gap-4 px-4 pt-4 pb-4", gridClassName)}>
        {Array.from({ length: PENDING_CARDS }, (_, index) => (
          <SkeletonBox
            className="aspect-video"
            height="auto"
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder slots
            key={index}
            radius="0.5rem"
            width="100%"
          />
        ))}
      </div>
    </output>
  );
}
