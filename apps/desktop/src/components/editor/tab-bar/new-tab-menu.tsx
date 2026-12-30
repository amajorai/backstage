// The two menus at the end of the strip: a new tab, and every open tab.
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerSeparator,
  DropDrawerShortcut,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import { Check, ChevronDown, CircleDot, FileVideo, Plus } from "lucide-react";
import {
  labelOf,
  noDrag,
  PAGE_ICONS,
  PAGE_LABELS,
  TabIcon,
} from "@/components/editor/tab-bar/tab-chip";
import { NEW_TAB_MENU_PAGES } from "@/lib/page-availability";
import { click as playClick } from "@/lib/sounds";
import { type PageId, useTabsStore } from "@/stores/use-tabs-store";
import { CaptureToolbarMenuItem } from "@/studio/capture-bridge/CaptureToolbarEntry";
import {
  isMacPlatform,
  recorderHotkeyLabels,
} from "@/studio/recorder/recorder-hotkeys";
import { openRecorder } from "@/studio/stores/studio-ui-store";
import { importVideoFromDisk } from "@/studio/studio-actions";

/** The "+" button: opens any page as its own tab. */
export function NewTabMenu({
  onPageChange,
}: {
  onPageChange?: (page: PageId) => void;
}) {
  return (
    <DropDrawer>
      <DropDrawerTrigger
        aria-label="Open a new tab"
        className="bs-over-drag relative ml-1 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:bg-foreground/[0.06] data-[state=open]:bg-foreground/[0.06]"
        onMouseDown={(e) => e.stopPropagation()}
        style={noDrag}
      >
        <Plus className="size-4" />
      </DropDrawerTrigger>
      <DropDrawerContent
        align="start"
        className="w-64 whitespace-nowrap"
        side="bottom"
      >
        <DropDrawerItem
          onClick={() => {
            playClick();
            openRecorder();
          }}
        >
          <CircleDot className="size-3 shrink-0 text-red-600 dark:text-red-400" />
          New Recording
          <DropDrawerShortcut>
            {recorderHotkeyLabels(isMacPlatform()).record}
          </DropDrawerShortcut>
        </DropDrawerItem>
        <CaptureToolbarMenuItem iconClassName="size-3" />
        <DropDrawerItem
          onClick={() => {
            playClick();
            importVideoFromDisk().catch(() => undefined);
          }}
        >
          <FileVideo className="size-3 shrink-0" />
          Import Video to Edit
        </DropDrawerItem>
        <DropDrawerSeparator />
        {NEW_TAB_MENU_PAGES.map((p) => (
          <DropDrawerItem
            key={p}
            onClick={() => {
              playClick();
              onPageChange?.(p);
            }}
          >
            {PAGE_ICONS[p]}
            {PAGE_LABELS[p]}
          </DropDrawerItem>
        ))}
      </DropDrawerContent>
    </DropDrawer>
  );
}

/** Every open tab by name. */
export function AllTabsMenu() {
  const tabs = useTabsStore((s) => s.tabs);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  const setActiveTab = useTabsStore((s) => s.setActiveTab);
  return (
    <DropDrawer>
      <DropDrawerTrigger
        aria-label="Show all tabs"
        className="bs-over-drag relative ml-0.5 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:bg-foreground/[0.06]"
        onMouseDown={(e) => e.stopPropagation()}
        style={noDrag}
        title="All tabs"
      >
        <ChevronDown className="size-4" />
      </DropDrawerTrigger>
      <DropDrawerContent
        align="start"
        className="max-h-[70vh] w-64 overflow-y-auto"
        side="bottom"
      >
        {tabs.map((t) => (
          <DropDrawerItem
            key={t.id}
            onClick={() => {
              playClick();
              setActiveTab(t.id);
            }}
          >
            <span className="flex size-3 shrink-0 items-center justify-center">
              <TabIcon strong={t.id === activeTabId} tab={t} />
            </span>
            <span className="min-w-0 truncate">{labelOf(t)}</span>
            {t.id === activeTabId && (
              <Check className="ml-auto size-3.5 shrink-0" />
            )}
          </DropDrawerItem>
        ))}
      </DropDrawerContent>
    </DropDrawer>
  );
}
