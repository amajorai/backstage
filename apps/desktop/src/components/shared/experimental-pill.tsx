import { Badge } from "@repo/ui/badge";
import { isPageExperimental } from "@/lib/page-availability";
import { cn } from "@/lib/utils";
import type { PageId } from "@/stores/use-tabs-store";

/**
 * A small amber "Experimental" pill for a page that is still being built.
 * Renders nothing for a page that is not in the experimental list, so taking
 * a page out of that list removes every pill for it.
 */
export function ExperimentalPill({
  page,
  className,
}: {
  page: PageId;
  className?: string;
}) {
  if (!isPageExperimental(page)) {
    return null;
  }
  return (
    <Badge
      className={cn(
        "h-[18px] bg-amber-500/15 px-1.5 font-medium text-[11px] text-amber-700 leading-none dark:text-amber-300",
        className
      )}
      title="Still being built. It may change or break."
      variant="secondary"
    >
      Experimental
    </Badge>
  );
}
