import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@repo/ui/alert-dialog";
import { Badge } from "@repo/ui/badge";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@repo/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@repo/ui/dropdown-menu";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowUpFromLine,
  Check,
  ChevronDown,
  CircleDot,
  Clapperboard,
  Columns2,
  Compass,
  Copy,
  Equal,
  File,
  FileVideo,
  GalleryHorizontal,
  GitBranch,
  MessageCircle,
  Plus,
  RotateCcw,
  Rows2,
  Settings,
  Sparkles,
  Trash2,
  Tv2,
  Ungroup,
  X,
  XSquare,
} from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { BackstageMark } from "@/components/backstage-mark";
import {
  getCurrentSeason,
  SEASONS,
  SnowfallBackground,
} from "@/components/snow-flakes";
import {
  type StripSegment,
  splitKey,
  stripSegments,
} from "@/components/tabs/tab-strip-model";
import {
  type StripDrag,
  useTabStripDrag,
} from "@/components/tabs/use-tab-strip-drag";
import { useTabDragStore } from "@/components/workspace/tab-drag";
import * as sounds from "@/lib/sounds";
import { isEqualized, leafOrder } from "@/lib/split-tree";
import { useLiveHistoryIndexes } from "@/stores/editor-store-registry";
import { tabLabel } from "@/stores/tab-descriptors";
import { findSplit, type SplitGroup, visibleTabIds } from "@/stores/tab-splits";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import type { PageId, TabEntry } from "@/stores/use-tabs-store";
import { isTabDirty, useTabsStore } from "@/stores/use-tabs-store";
import { CaptureToolbarMenuItem } from "@/studio/capture-bridge/CaptureToolbarEntry";
import { RecordButton } from "@/studio/components/RecordButton";
import {
  isMacPlatform,
  recorderHotkeyLabels,
} from "@/studio/recorder/recorder-hotkeys";
import { openRecorder } from "@/studio/stores/studio-ui-store";
import { importVideoFromDisk } from "@/studio/studio-actions";

const PAGE_LABELS: Record<PageId, string> = {
  gallery: "Home",
  "ai-generate": "Generate",
  "ai-projects": "Sessions",
  trash: "Trash",
  archive: "Archive",
  settings: "Settings",
  explore: "Discovery",
  "my-channel": "My Channel",
};

const EXPERIMENTAL_PAGES = new Set<PageId>(["ai-projects", "my-channel"]);

const PAGE_ICONS: Record<PageId, ReactNode> = {
  gallery: <GalleryHorizontal className="size-3 shrink-0" />,
  "ai-generate": <Sparkles className="size-3 shrink-0" />,
  "ai-projects": <GitBranch className="size-3 shrink-0" />,
  trash: <Trash2 className="size-3 shrink-0" />,
  archive: <File className="size-3 shrink-0" />,
  settings: <Settings className="size-3 shrink-0" />,
  explore: <Compass className="size-3 shrink-0" />,
  "my-channel": <Tv2 className="size-3 shrink-0" />,
};

// Order the "+" menu offers pages in.
const ADDABLE_PAGES: PageId[] = [
  "gallery",
  "ai-generate",
  "ai-projects",
  "my-channel",
  "explore",
  "archive",
  "trash",
  // Not a tab: it opens the Settings dialog.
  "settings",
];

const noDrag = { WebkitAppRegion: "no-drag" } as CSSProperties;

const DIGIT_KEY = /^[1-9]$/;
const MAC_AGENT = /Mac/;

/** Browser convention: Ctrl+1..8 jump to that tab, Ctrl+9 to the last. */
function tabForDigit<T>(tabs: readonly T[], key: string): T | undefined {
  const n = Number(key);
  return n === 9 ? tabs.at(-1) : tabs[n - 1];
}

const labelOf = (tab: TabEntry): string => tabLabel(tab, PAGE_LABELS);

/**
 * Close sits at the trailing end, where browsers put it, so a click on a tab's
 * icon switches tabs instead of closing it. Unsaved work shows a dot in the
 * same slot until the tab is hovered.
 */
function TabCloseSlot({
  dirty,
  isActive,
  label,
  onClose,
}: {
  dirty: boolean;
  isActive: boolean;
  label: string;
  onClose: () => void;
}) {
  const resting = isActive && !dirty ? "opacity-60" : "opacity-0";
  return (
    <span className="relative -mr-1.5 flex size-4 shrink-0 items-center justify-center">
      {dirty && (
        <span className="size-1.5 rounded-full bg-amber-400 transition-opacity group-focus-within:opacity-0 group-hover:opacity-0" />
      )}
      <button
        aria-label={`Close ${label}`}
        className={`absolute inset-0 flex items-center justify-center rounded transition-opacity hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 ${resting}`}
        onClick={(e) => {
          e.stopPropagation();
          sounds.click();
          onClose();
        }}
        // A press on the cross never starts a tab drag.
        onPointerDown={(e) => e.stopPropagation()}
        style={noDrag}
        type="button"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}

/** Page tabs show their page icon, image tabs a file, video tabs a clapperboard. */
function TabIcon({ tab, strong }: { tab: TabEntry; strong: boolean }) {
  if (tab.kind === "page") {
    return PAGE_ICONS[tab.page];
  }
  const className = `size-3 ${strong ? "text-foreground" : "opacity-60"}`;
  return tab.kind === "video" ? (
    <Clapperboard className={className} />
  ) : (
    <File className={className} />
  );
}

/** How a unit of the strip moves while something is dragged. */
const dragStyle = (drag: StripDrag | null, key: string): CSSProperties => {
  if (!drag) {
    return {};
  }
  if (drag.key === key) {
    return drag.lifted
      ? { opacity: 0.35 }
      : {
          transform: `translateX(${drag.dx}px)`,
          transition: "none",
          zIndex: 5,
          cursor: "grabbing",
        };
  }
  const shift = drag.shifts.get(key);
  return shift ? { transform: `translateX(${shift}px)` } : {};
};

interface TabChipProps {
  tab: TabEntry;
  /** The tab with the focus. */
  isActive: boolean;
  /** On screen in a split, without the focus. */
  isOnScreen: boolean;
  inBracket: boolean;
  dirty: boolean;
  entering: boolean;
  drag: StripDrag | null;
  menu: ReactNode;
  onActivate: () => void;
  onClose: () => void;
  onPointerDown: (event: ReactPointerEvent) => void;
}

function TabChip({
  tab,
  isActive,
  isOnScreen,
  inBracket,
  dirty,
  entering,
  drag,
  menu,
  onActivate,
  onClose,
  onPointerDown,
}: TabChipProps) {
  const label = labelOf(tab);
  const isExperimental =
    tab.kind === "page" && EXPERIMENTAL_PAGES.has(tab.page);
  let state = "idle";
  if (isActive) {
    state = "active";
  } else if (isOnScreen) {
    state = "on-screen";
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          aria-selected={isActive}
          className={`bs-tab bs-tab-unit group flex min-w-16 max-w-[11.5rem] flex-[0_1_auto] cursor-pointer select-none items-center gap-1.5 overflow-hidden px-3 font-medium text-xs ${
            inBracket ? "h-7 rounded-[7px]" : "h-8 rounded-md"
          }`}
          data-dragging={drag?.key === tab.id ? "true" : undefined}
          data-enter={entering ? "true" : undefined}
          data-state={state}
          data-strip-segment={inBracket ? undefined : tab.id}
          data-strip-tab={tab.id}
          onAuxClick={(e) => {
            if (e.button === 1) {
              e.preventDefault();
              onClose();
            }
          }}
          onClick={onActivate}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onActivate();
            }
          }}
          // Keeps a press on a tab from dragging the window.
          onMouseDown={(e) => {
            e.stopPropagation();
            if (e.button === 1) {
              // No autoscroll cursor on a middle click.
              e.preventDefault();
            }
          }}
          onPointerDown={onPointerDown}
          role="tab"
          style={{ ...noDrag, ...dragStyle(drag, tab.id) }}
          tabIndex={isActive ? 0 : -1}
          title={label}
        >
          <span className="flex size-3 shrink-0 items-center justify-center">
            <TabIcon strong={isActive || isOnScreen} tab={tab} />
          </span>
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {isExperimental && (
            <span
              className="size-1.5 shrink-0 rounded-full bg-muted-foreground/50"
              title="Experimental"
            />
          )}
          <TabCloseSlot
            dirty={dirty}
            isActive={isActive}
            label={label}
            onClose={onClose}
          />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-60">{menu}</ContextMenuContent>
    </ContextMenu>
  );
}

/** The leading button of a split's bracket: turn, even out or end the split. */
function SplitMenu({ split }: { split: SplitGroup }) {
  const setSplitOrientation = useTabsStore((s) => s.setSplitOrientation);
  const equalizeSplit = useTabsStore((s) => s.equalizeSplit);
  const unsplit = useTabsStore((s) => s.unsplit);
  const columns = split.root.orientation === "columns";
  const Icon = columns ? Columns2 : Rows2;
  const firstTabId = leafOrder(split.root)[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Split view options"
        className="bs-split-handle flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:bg-foreground/[0.07] data-[popup-open]:text-foreground"
        onMouseDown={(e) => e.stopPropagation()}
        style={noDrag}
        title="Split view"
      >
        <Icon className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56" side="bottom">
        <DropdownMenuItem
          onClick={() => {
            sounds.click();
            setSplitOrientation(split.id, "columns");
          }}
        >
          <Columns2 className="size-3.5 shrink-0" />
          Side by Side
          {columns && <Check className="ml-auto size-3.5" />}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            sounds.click();
            setSplitOrientation(split.id, "rows");
          }}
        >
          <Rows2 className="size-3.5 shrink-0" />
          Stacked
          {!columns && <Check className="ml-auto size-3.5" />}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={isEqualized(split.root)}
          onClick={() => {
            sounds.click();
            equalizeSplit(split.id);
          }}
        >
          <Equal className="size-3.5 shrink-0" />
          Even Out Panes
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            sounds.click();
            if (firstTabId) {
              unsplit(firstTabId);
            }
          }}
        >
          <Ungroup className="size-3.5 shrink-0" />
          End Split View
          <DropdownMenuShortcut>Ctrl+\</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The tab under the pointer while it is dragged over the workspace. */
function DragGhost({ tabs }: { tabs: TabEntry[] }) {
  const draggingId = useTabDragStore((s) => s.draggingId);
  const overWorkspace = useTabDragStore((s) => s.overWorkspace);
  const x = useTabDragStore((s) => s.x);
  const y = useTabDragStore((s) => s.y);
  const tab = tabs.find((t) => t.id === draggingId);
  if (!(tab && overWorkspace)) {
    return null;
  }
  return (
    <div
      aria-hidden="true"
      className="bs-tab-ghost pointer-events-none fixed top-0 left-0 z-[2000] flex h-8 max-w-[11.5rem] items-center gap-1.5 rounded-md bg-background px-3 font-medium text-foreground text-xs"
      style={{ transform: `translate(${x + 12}px, ${y + 12}px)` }}
    >
      <span className="flex size-3 shrink-0 items-center justify-center">
        <TabIcon strong tab={tab} />
      </span>
      <span className="min-w-0 truncate">{labelOf(tab)}</span>
    </div>
  );
}

export function TabBar({
  onPageChange,
  assistant,
}: {
  onPageChange?: (page: PageId) => void;
  /** When set, shows the assistant toggle at the right end of the bar. */
  assistant?: { open: boolean; onToggle: () => void };
}) {
  const { seasonalEffectsEnabled, previewSeasonTheme } = useAppSettingsStore();
  let activeSeason: (typeof SEASONS)[number] | null | undefined = null;
  if (previewSeasonTheme) {
    activeSeason = SEASONS.find((s) => s.id === previewSeasonTheme);
  } else if (seasonalEffectsEnabled) {
    activeSeason = getCurrentSeason();
  }

  const [bounceKey, setBounceKey] = useState(0);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [ctrlTabPendingId, setCtrlTabPendingId] = useState<string | null>(null);
  const ctrlTabPendingIdRef = useRef<string | null>(null);
  const ctrlTabLastTimeRef = useRef<number>(0);
  const barRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({
    scrolls: false,
    atStart: true,
    atEnd: true,
  });

  const tabs = useTabsStore((s) => s.tabs);
  const splits = useTabsStore((s) => s.splits);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  const closedTabs = useTabsStore((s) => s.closedTabs);
  const setActiveTab = useTabsStore((s) => s.setActiveTab);
  const closeTab = useTabsStore((s) => s.closeTab);
  const closeOtherTabs = useTabsStore((s) => s.closeOtherTabs);
  const duplicateTab = useTabsStore((s) => s.duplicateTab);
  const reopenClosedTab = useTabsStore((s) => s.reopenClosedTab);
  const splitPane = useTabsStore((s) => s.splitPane);
  const removeFromSplit = useTabsStore((s) => s.removeFromSplit);
  const unsplit = useTabsStore((s) => s.unsplit);
  const toggleSplit = useTabsStore((s) => s.toggleSplit);
  // Each image tab has its own editor store; dirty dots read every one.
  const historyIndexes = useLiveHistoryIndexes();

  const { drag, snap, onTabPointerDown, consumeClick } = useTabStripDrag(
    stripRef,
    barRef
  );

  const segments = useMemo(() => stripSegments(tabs, splits), [tabs, splits]);
  const shownIds = useMemo(
    () => visibleTabIds(splits, activeTabId),
    [splits, activeTabId]
  );
  const shownId = ctrlTabPendingId ?? activeTabId;

  // Tabs that were already open do not play the opening animation again
  // when a drag moves them in or out of a bracket.
  const seenTabIds = useRef(new Set(tabs.map((t) => t.id)));
  const enteringIds = tabs
    .filter((t) => !seenTabIds.current.has(t.id))
    .map((t) => t.id);
  useEffect(() => {
    seenTabIds.current = new Set(tabs.map((t) => t.id));
  }, [tabs]);

  // Stable refs so the keyboard handler never goes stale
  const tabsRef = useRef(tabs);
  const activeTabIdRef = useRef(activeTabId);
  const historyIndexesRef = useRef(historyIndexes);
  tabsRef.current = tabs;
  activeTabIdRef.current = activeTabId;
  historyIndexesRef.current = historyIndexes;
  ctrlTabPendingIdRef.current = ctrlTabPendingId;

  const dirtyOf = (tab: TabEntry) => isTabDirty(tab, historyIndexes[tab.id]);

  const guardDirty = (tab: TabEntry | null, action: () => void) => {
    if (tab && dirtyOf(tab)) {
      setPendingAction(() => action);
    } else {
      action();
    }
  };

  const handleCloseTab = (tab: TabEntry) => {
    guardDirty(tab, () => closeTab(tab.id));
  };

  const handleCloseOtherTabs = (tab: TabEntry) => {
    const others = tabs.filter((t) => t.id !== tab.id);
    if (others.some((t) => dirtyOf(t))) {
      setPendingAction(() => () => closeOtherTabs(tab.id));
    } else {
      closeOtherTabs(tab.id);
    }
  };

  // Keyboard shortcuts — use refs so the handler is registered once
  useLayoutEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.ctrlKey) {
        return;
      }
      const tabs = tabsRef.current;
      const activeTabId = activeTabIdRef.current;

      if (e.key === "Tab") {
        e.preventDefault();
        if (tabs.length === 0) {
          return;
        }
        const now = performance.now();
        if (now - ctrlTabLastTimeRef.current < 80) {
          return;
        }
        ctrlTabLastTimeRef.current = now;
        const currentId = ctrlTabPendingIdRef.current ?? activeTabId;
        const idx = tabs.findIndex((t) => t.id === currentId);
        const next = e.shiftKey
          ? (idx - 1 + tabs.length) % tabs.length
          : (idx + 1) % tabs.length;
        const nextId = tabs[next].id;
        ctrlTabPendingIdRef.current = nextId;
        flushSync(() => setCtrlTabPendingId(nextId));
      } else if (!(e.shiftKey || e.altKey) && DIGIT_KEY.test(e.key)) {
        const target = tabForDigit(tabs, e.key);
        if (target) {
          e.preventDefault();
          setActiveTab(target.id);
        }
      } else if (!(e.shiftKey || e.altKey) && e.key === "\\") {
        e.preventDefault();
        toggleSplit();
      } else if (e.shiftKey && e.key === "T") {
        e.preventDefault();
        reopenClosedTab();
      } else if (e.key === "w") {
        e.preventDefault();
        const activeTab = tabs.find((t) => t.id === activeTabId);
        if (!activeTab) {
          return;
        }
        if (
          activeTab.kind === "project" &&
          activeTab.savedHistoryIndex !== -1 &&
          isTabDirty(activeTab, historyIndexesRef.current[activeTab.id])
        ) {
          setPendingAction(() => () => closeTab(activeTab.id));
          return;
        }
        closeTab(activeTab.id);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== "Control") {
        return;
      }
      const pendingId = ctrlTabPendingIdRef.current;
      if (pendingId) {
        setActiveTab(pendingId);
        ctrlTabPendingIdRef.current = null;
        setCtrlTabPendingId(null);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [setActiveTab, reopenClosedTab, closeTab, toggleSplit]);

  // When the tabs no longer fit they stop shrinking and the strip scrolls.
  const measureOverflow = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) {
      return;
    }
    const next = {
      scrolls: strip.scrollWidth > strip.clientWidth + 1,
      atStart: strip.scrollLeft <= 1,
      atEnd: strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1,
    };
    setOverflow((prev) =>
      prev.scrolls === next.scrolls &&
      prev.atStart === next.atStart &&
      prev.atEnd === next.atEnd
        ? prev
        : next
    );
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new set of segments means new children to observe.
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!strip) {
      return;
    }
    measureOverflow();
    const observer = new ResizeObserver(measureOverflow);
    observer.observe(strip);
    for (const child of strip.children) {
      observer.observe(child);
    }
    return () => observer.disconnect();
  }, [measureOverflow, segments]);

  // The tab with the focus is always in view.
  useEffect(() => {
    const strip = stripRef.current;
    const chip = shownId
      ? strip?.querySelector<HTMLElement>(`[data-strip-tab="${shownId}"]`)
      : null;
    if (!(strip && chip)) {
      return;
    }
    const box = strip.getBoundingClientRect();
    const chipBox = chip.getBoundingClientRect();
    const margin = 24;
    if (chipBox.left < box.left + margin) {
      strip.scrollBy({ left: chipBox.left - box.left - margin });
    } else if (chipBox.right > box.right - margin) {
      strip.scrollBy({ left: chipBox.right - box.right + margin });
    }
  }, [shownId]);

  const handleBarMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) {
      return;
    }
    // React portals (Radix dropdowns, dialogs) bubble through the React tree
    // but their DOM nodes live outside this bar element. If the actual DOM target
    // is not inside the bar, it came from a portal — don't start dragging.
    if (!e.currentTarget.contains(e.target as Node)) {
      return;
    }
    getCurrentWindow().startDragging();
  };

  const isMac = MAC_AGENT.test(navigator.userAgent);

  const tabMenu = (tab: TabEntry): ReactNode => {
    const tabSplit = findSplit(splits, tab.id);
    const onScreen = shownIds.includes(tab.id);
    const others = tabs.filter((t) => t.id !== tab.id);
    return (
      <>
        {!onScreen && activeTabId && (
          <>
            <ContextMenuItem
              onClick={() => {
                sounds.click();
                splitPane(tab.id, activeTabId, "right");
              }}
            >
              <Columns2 className="mr-2 size-4" />
              Show Beside Current Tab
            </ContextMenuItem>
            <ContextMenuItem
              onClick={() => {
                sounds.click();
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
                    sounds.click();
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
                sounds.click();
                removeFromSplit(tab.id);
              }}
            >
              <ArrowUpFromLine className="mr-2 size-4" />
              Move Out of Split
            </ContextMenuItem>
            <ContextMenuItem
              onClick={() => {
                sounds.click();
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
              sounds.click();
              duplicateTab(tab.id);
            }}
          >
            <Copy className="mr-2 size-4" />
            Duplicate Tab
          </ContextMenuItem>
        )}
        <ContextMenuItem
          onClick={() => {
            sounds.click();
            handleCloseTab(tab);
          }}
        >
          <X className="mr-2 size-4" />
          Close Tab
          <ContextMenuShortcut>Ctrl+W</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          disabled={tabs.length <= 1}
          onClick={() => {
            sounds.click();
            handleCloseOtherTabs(tab);
          }}
        >
          <XSquare className="mr-2 size-4" />
          Close Other Tabs
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={closedTabs.length === 0}
          onClick={() => {
            sounds.click();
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
  };

  const chip = (tab: TabEntry, inBracket: boolean): ReactNode => (
    <TabChip
      dirty={dirtyOf(tab)}
      drag={drag}
      entering={enteringIds.includes(tab.id)}
      inBracket={inBracket}
      isActive={tab.id === shownId}
      isOnScreen={
        !ctrlTabPendingId && tab.id !== shownId && shownIds.includes(tab.id)
      }
      key={tab.id}
      menu={tabMenu(tab)}
      onActivate={() => {
        if (consumeClick()) {
          return;
        }
        sounds.click();
        setActiveTab(tab.id);
      }}
      onClose={() => handleCloseTab(tab)}
      onPointerDown={(event) => onTabPointerDown(tab.id, event)}
      tab={tab}
    />
  );

  const segment = (item: StripSegment): ReactNode => {
    if (item.kind === "tab") {
      return chip(item.tab, false);
    }
    const key = splitKey(item.split.id);
    const onScreen = item.tabs.some((t) => shownIds.includes(t.id));
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: only stops the title bar's window drag; the tabs inside are the controls.
      // biome-ignore lint/a11y/noNoninteractiveElementInteractions: as above.
      <div
        className="bs-split-bracket bs-tab-unit flex h-8 min-w-0 flex-[0_1_auto] items-center gap-0.5 rounded-[9px] p-0.5"
        data-on-screen={onScreen ? "true" : undefined}
        data-strip-segment={key}
        data-strip-split={item.split.id}
        key={key}
        onMouseDown={(e) => e.stopPropagation()}
        style={{ ...noDrag, ...dragStyle(drag, key) }}
      >
        <SplitMenu split={item.split} />
        {item.tabs.map((t) => chip(t, true))}
      </div>
    );
  };

  return (
    <>
      <div
        className={`bs-tab-bar absolute inset-x-0 top-0 flex h-12 items-center gap-2 ${isMac ? "pr-2 pl-[96px]" : "pr-[139px] pl-3"}`}
        onMouseDown={handleBarMouseDown}
        ref={barRef}
      >
        {activeSeason && (
          <SnowfallBackground
            className="pointer-events-none h-[48px]"
            color={activeSeason.color}
            count={30}
            emoji={activeSeason.emoji}
            fadeBottom
            maxOpacity={1}
            maxSize={activeSeason.maxSize ?? 30}
            minOpacity={0}
            minSize={activeSeason.minSize ?? 1}
            speed={1}
            wind
            zIndex={50}
          />
        )}

        {!isMac && (
          <>
            {/* Logo */}
            <button
              className="bs-over-drag relative flex shrink-0 cursor-pointer items-center px-1.5 outline-none"
              onClick={() => setBounceKey((k) => k + 1)}
              onMouseDown={(e) => e.stopPropagation()}
              style={noDrag}
              type="button"
            >
              <BackstageMark
                className={`transition-opacity hover:opacity-85 active:opacity-60 ${bounceKey > 0 ? "bs-tab-logo-bounce" : ""}`}
                key={bounceKey}
                size={16}
              />
            </button>
          </>
        )}

        {/* One island for the tabs: they shrink while they fit; after that
            the strip scrolls and the "+" stays in reach. */}
        <div className="bs-island bs-island-pill bs-over-drag relative flex min-w-0 flex-[0_1_auto] items-center p-1">
          <div
            className="bs-tab-strip bs-over-drag relative flex min-w-0 flex-[0_1_auto] items-center gap-1.5 overflow-x-auto overflow-y-hidden"
            data-dragging={drag ? "true" : undefined}
            data-fade-end={
              overflow.scrolls && !overflow.atEnd ? "true" : undefined
            }
            data-fade-start={
              overflow.scrolls && !overflow.atStart ? "true" : undefined
            }
            data-snap={snap ? "true" : undefined}
            onScroll={measureOverflow}
            onWheel={(e) => {
              if (!overflow.scrolls || e.deltaX !== 0) {
                return;
              }
              e.currentTarget.scrollLeft += e.deltaY;
            }}
            ref={stripRef}
            role="tablist"
          >
            {segments.map(segment)}
          </div>

          {/* New-tab button — opens any page as its own tab */}
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Open a new tab"
              className="bs-over-drag relative ml-1 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:bg-foreground/[0.06] data-[state=open]:bg-foreground/[0.06]"
              onMouseDown={(e) => e.stopPropagation()}
              style={noDrag}
            >
              <Plus className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-64 whitespace-nowrap"
              side="bottom"
            >
              <DropdownMenuItem
                onClick={() => {
                  sounds.click();
                  openRecorder();
                }}
              >
                <CircleDot className="size-3 shrink-0 text-red-600 dark:text-red-400" />
                New Recording
                <DropdownMenuShortcut>
                  {recorderHotkeyLabels(isMacPlatform()).record}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
              <CaptureToolbarMenuItem iconClassName="size-3" />
              <DropdownMenuItem
                onClick={() => {
                  sounds.click();
                  importVideoFromDisk().catch(() => undefined);
                }}
              >
                <FileVideo className="size-3 shrink-0" />
                Import Video to Edit
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {ADDABLE_PAGES.map((p) => (
                <DropdownMenuItem
                  key={p}
                  onClick={() => {
                    sounds.click();
                    onPageChange?.(p);
                  }}
                >
                  {PAGE_ICONS[p]}
                  {PAGE_LABELS[p]}
                  {EXPERIMENTAL_PAGES.has(p) && (
                    // Neutral, not red: red reads as an error, and this is
                    // only a "still in progress" label.
                    <Badge
                      className="ml-auto font-normal text-muted-foreground"
                      variant="outline"
                    >
                      Experimental
                    </Badge>
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Every open tab by name, once the strip has to scroll */}
          {overflow.scrolls && (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Show all tabs"
                className="bs-over-drag relative ml-0.5 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:bg-foreground/[0.06]"
                onMouseDown={(e) => e.stopPropagation()}
                style={noDrag}
                title="All tabs"
              >
                <ChevronDown className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-[70vh] w-64 overflow-y-auto"
                side="bottom"
              >
                {tabs.map((t) => (
                  <DropdownMenuItem
                    key={t.id}
                    onClick={() => {
                      sounds.click();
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
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        <div className="min-w-4 flex-1 self-stretch" />

        <RecordButton className="bs-island bs-island-pill h-9 px-3.5" />

        {assistant && (
          <button
            aria-pressed={assistant.open}
            className={`bs-island bs-island-pill bs-over-drag relative flex h-9 shrink-0 cursor-pointer items-center gap-1.5 px-3.5 font-medium text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
              assistant.open
                ? "bg-background text-foreground"
                : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
            }`}
            onClick={() => {
              sounds.click();
              assistant.onToggle();
            }}
            onMouseDown={(e) => e.stopPropagation()}
            style={noDrag}
            type="button"
          >
            <MessageCircle className="size-3.5 shrink-0" />
            Assistant
          </button>
        )}
      </div>

      <DragGhost tabs={tabs} />

      <AlertDialog
        onOpenChange={(open) => {
          if (!open) {
            setPendingAction(null);
          }
        }}
        open={pendingAction !== null}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unsaved Changes</AlertDialogTitle>
            <AlertDialogDescription>
              You have unsaved changes. Discard them and continue, or cancel to
              go back and save first.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => sounds.click()}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                sounds.click();
                pendingAction?.();
                setPendingAction(null);
              }}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
