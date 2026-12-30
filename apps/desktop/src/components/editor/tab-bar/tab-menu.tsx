// The right-click menu of a tab.
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@repo/ui/context-menu";
import {
  ArrowUpFromLine,
  Columns2,
  Copy,
  RotateCcw,
  Rows2,
  Ungroup,
  X,
  XSquare,
} from "lucide-react";
import { labelOf, TabIcon } from "@/components/editor/tab-bar/tab-chip";
import { click as playClick } from "@/lib/sounds";
import { findSplit } from "@/stores/tab-splits";
import { type TabEntry, useTabsStore } from "@/stores/use-tabs-store";

interface TabMenuProps {
  onClose: (tab: TabEntry) => void;
  onCloseOthers: (tab: TabEntry) => void;
  /** The tabs on screen now. */
  shownIds: string[];
  tab: TabEntry;
}

export function TabMenu({
  onClose,
  onCloseOthers,
  shownIds,
  tab,
}: TabMenuProps) {
  const tabs = useTabsStore((s) => s.tabs);
  const splits = useTabsStore((s) => s.splits);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  const closedTabs = useTabsStore((s) => s.closedTabs);
  const duplicateTab = useTabsStore((s) => s.duplicateTab);
  const reopenClosedTab = useTabsStore((s) => s.reopenClosedTab);
  const splitPane = useTabsStore((s) => s.splitPane);
  const removeFromSplit = useTabsStore((s) => s.removeFromSplit);
  const unsplit = useTabsStore((s) => s.unsplit);
  const tabSplit = findSplit(splits, tab.id);
  const onScreen = shownIds.includes(tab.id);
  const others = tabs.filter((t) => t.id !== tab.id);
  return (
    <>
      {!onScreen && activeTabId && (
        <>
          <ContextMenuItem
            onClick={() => {
              playClick();
              splitPane(tab.id, activeTabId, "right");
            }}
          >
            <Columns2 className="mr-2 size-4" />
            Show Beside Current Tab
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => {
              playClick();
              splitPane(tab.id, activeTabId, "down");
            }}
          >
            <Rows2 className="mr-2 size-4" />
            Show Below Current Tab
          </ContextMenuItem>
        </>
      )}
      {onScreen && !tabSplit && (
        <ContextMenuSub>
          <ContextMenuSubTrigger disabled={others.length === 0}>
            <Columns2 className="mr-2 size-4" />
            Split View With
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-56">
            {others.map((other) => (
              <ContextMenuItem
                key={other.id}
                onClick={() => {
                  playClick();
                  splitPane(other.id, tab.id, "right");
                }}
              >
                <span className="mr-2 flex size-4 shrink-0 items-center justify-center">
                  <TabIcon strong={false} tab={other} />
                </span>
                <span className="min-w-0 truncate">{labelOf(other)}</span>
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
      )}
      {tabSplit && (
        <>
          <ContextMenuItem
            onClick={() => {
              playClick();
              removeFromSplit(tab.id);
            }}
          >
            <ArrowUpFromLine className="mr-2 size-4" />
            Move Out of Split
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => {
              playClick();
              unsplit(tab.id);
            }}
          >
            <Ungroup className="mr-2 size-4" />
            End Split View
            {onScreen && <ContextMenuShortcut>Ctrl+\</ContextMenuShortcut>}
          </ContextMenuItem>
        </>
      )}
      <ContextMenuSeparator />
      {tab.kind === "project" && (
        <ContextMenuItem
          onClick={() => {
            playClick();
            duplicateTab(tab.id);
          }}
        >
          <Copy className="mr-2 size-4" />
          Duplicate Tab
        </ContextMenuItem>
      )}
      <ContextMenuItem
        onClick={() => {
          playClick();
          onClose(tab);
        }}
      >
        <X className="mr-2 size-4" />
        Close Tab
        <ContextMenuShortcut>Ctrl+W</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem
        disabled={tabs.length <= 1}
        onClick={() => {
          playClick();
          onCloseOthers(tab);
        }}
      >
        <XSquare className="mr-2 size-4" />
        Close Other Tabs
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        disabled={closedTabs.length === 0}
        onClick={() => {
          playClick();
          reopenClosedTab();
        }}
      >
        <RotateCcw className="mr-2 size-4" />
        <div className="flex min-w-0 flex-col">
          Reopen Closed Tab
          {closedTabs.length > 0 && (
            <span className="truncate text-muted-foreground text-xs">
              {labelOf(closedTabs[0])}
            </span>
          )}
        </div>
      </ContextMenuItem>
    </>
  );
}
