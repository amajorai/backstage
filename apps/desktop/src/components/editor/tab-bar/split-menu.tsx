// The menu of a split: its direction and how to end it.
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerSeparator,
  DropDrawerShortcut,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import { Check, Columns2, Equal, Rows2, Ungroup } from "lucide-react";
import { noDrag } from "@/components/editor/tab-bar/tab-chip";
import { click as playClick } from "@/lib/sounds";
import { isEqualized, leafOrder } from "@/lib/split-tree";
import type { SplitGroup } from "@/stores/tab-splits";
import { useTabsStore } from "@/stores/use-tabs-store";

/** The leading button of a split's bracket: turn, even out or end the split. */
export function SplitMenu({ split }: { split: SplitGroup }) {
  const setSplitOrientation = useTabsStore((s) => s.setSplitOrientation);
  const equalizeSplit = useTabsStore((s) => s.equalizeSplit);
  const unsplit = useTabsStore((s) => s.unsplit);
  const columns = split.root.orientation === "columns";
  const Icon = columns ? Columns2 : Rows2;
  const firstTabId = leafOrder(split.root)[0];
  return (
    <DropDrawer>
      <DropDrawerTrigger
        aria-label="Split view options"
        className="bs-split-handle flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:bg-foreground/[0.07] data-[popup-open]:text-foreground"
        onMouseDown={(e) => e.stopPropagation()}
        style={noDrag}
        title="Split view"
      >
        <Icon className="size-3.5" />
      </DropDrawerTrigger>
      <DropDrawerContent align="start" className="w-56" side="bottom">
        <DropDrawerItem
          onClick={() => {
            playClick();
            setSplitOrientation(split.id, "columns");
          }}
        >
          <Columns2 className="size-3.5 shrink-0" />
          Side by Side
          {columns && <Check className="ml-auto size-3.5" />}
        </DropDrawerItem>
        <DropDrawerItem
          onClick={() => {
            playClick();
            setSplitOrientation(split.id, "rows");
          }}
        >
          <Rows2 className="size-3.5 shrink-0" />
          Stacked
          {!columns && <Check className="ml-auto size-3.5" />}
        </DropDrawerItem>
        <DropDrawerSeparator />
        <DropDrawerItem
          disabled={isEqualized(split.root)}
          onClick={() => {
            playClick();
            equalizeSplit(split.id);
          }}
        >
          <Equal className="size-3.5 shrink-0" />
          Even Out Panes
        </DropDrawerItem>
        <DropDrawerItem
          onClick={() => {
            playClick();
            if (firstTabId) {
              unsplit(firstTabId);
            }
          }}
        >
          <Ungroup className="size-3.5 shrink-0" />
          End Split View
          <DropDrawerShortcut>Ctrl+\</DropDrawerShortcut>
        </DropDrawerItem>
      </DropDrawerContent>
    </DropDrawer>
  );
}
