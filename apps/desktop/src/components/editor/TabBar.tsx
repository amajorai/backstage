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
  CircleDot,
  Clapperboard,
  Compass,
  File,
  FileVideo,
  GalleryHorizontal,
  GitBranch,
  MessageCircle,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Trash2,
  Tv2,
  X,
  XSquare,
} from "lucide-react";
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BackstageMark } from "@/components/backstage-mark";
import {
  getCurrentSeason,
  SEASONS,
  SnowfallBackground,
} from "@/components/snow-flakes";
import * as sounds from "@/lib/sounds";
import { tabLabel } from "@/stores/tab-descriptors";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useEditorStore } from "@/stores/use-editor-store";
import type { PageId, TabEntry } from "@/stores/use-tabs-store";
import { useTabsStore } from "@/stores/use-tabs-store";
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

const PAGE_ICONS: Record<PageId, React.ReactNode> = {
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
  "settings",
];

const noDrag = { WebkitAppRegion: "no-drag" } as React.CSSProperties;

const DIGIT_KEY = /^[1-9]$/;

/** Browser convention: Ctrl+1..8 jump to that tab, Ctrl+9 to the last. */
function tabForDigit<T>(tabs: readonly T[], key: string): T | undefined {
  const n = Number(key);
  return n === 9 ? tabs.at(-1) : tabs[n - 1];
}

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
        style={noDrag}
        type="button"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}

/** Page tabs show their page icon, image tabs a file, video tabs a clapperboard. */
function TabIcon({ tab, isActive }: { tab: TabEntry; isActive: boolean }) {
  if (tab.kind === "page") {
    return PAGE_ICONS[tab.page];
  }
  const className = `size-3 ${isActive ? "text-foreground" : "opacity-60"}`;
  return tab.kind === "video" ? (
    <Clapperboard className={className} />
  ) : (
    <File className={className} />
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
  const activeSeason = previewSeasonTheme
    ? SEASONS.find((s) => s.id === previewSeasonTheme)
    : seasonalEffectsEnabled
      ? getCurrentSeason()
      : null;

  const [bounceKey, setBounceKey] = useState(0);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const tabContainerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number | null>(null);
  const [ctrlTabPendingId, setCtrlTabPendingId] = useState<string | null>(null);
  const ctrlTabPendingIdRef = useRef<string | null>(null);
  const ctrlTabLastTimeRef = useRef<number>(0);

  useLayoutEffect(() => {
    const el = tabContainerRef.current;
    if (!el) return;
    setContainerWidth(el.offsetWidth);
    const ro = new ResizeObserver(() => setContainerWidth(el.offsetWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const tabs = useTabsStore((s) => s.tabs);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  const closedTabs = useTabsStore((s) => s.closedTabs);
  const setActiveTab = useTabsStore((s) => s.setActiveTab);
  const closeTab = useTabsStore((s) => s.closeTab);
  const closeOtherTabs = useTabsStore((s) => s.closeOtherTabs);
  const reopenClosedTab = useTabsStore((s) => s.reopenClosedTab);
  const reorderTabs = useTabsStore((s) => s.reorderTabs);
  const historyIndex = useEditorStore((s) => s.historyIndex);

  // Stable refs so keyboard handler never goes stale
  const tabsRef = useRef(tabs);
  const activeTabIdRef = useRef(activeTabId);
  const historyIndexRef = useRef(historyIndex);
  tabsRef.current = tabs;
  activeTabIdRef.current = activeTabId;
  historyIndexRef.current = historyIndex;
  ctrlTabPendingIdRef.current = ctrlTabPendingId;

  const isTabDirty = (tab: TabEntry) => {
    if (tab.kind !== "project") return false;
    if (tab.id === activeTabId) {
      return historyIndex !== tab.savedHistoryIndex;
    }
    const snapIndex = tab.snapshot?.historyIndex ?? -1;
    return snapIndex !== tab.savedHistoryIndex;
  };

  const guardDirty = (tab: TabEntry | null, action: () => void) => {
    if (tab && isTabDirty(tab)) {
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
    const anyDirty = others.some((t) => isTabDirty(t));
    if (anyDirty) {
      setPendingAction(() => () => closeOtherTabs(tab.id));
    } else {
      closeOtherTabs(tab.id);
    }
  };

  // Keyboard shortcuts — use refs so the handler is registered once
  useLayoutEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.ctrlKey) return;
      const tabs = tabsRef.current;
      const activeTabId = activeTabIdRef.current;

      if (e.key === "Tab") {
        e.preventDefault();
        if (tabs.length === 0) return;
        const now = performance.now();
        if (now - ctrlTabLastTimeRef.current < 80) return;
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
      } else if (e.shiftKey && e.key === "T") {
        e.preventDefault();
        reopenClosedTab();
      } else if (e.key === "w") {
        e.preventDefault();
        const activeTab = tabs.find((t) => t.id === activeTabId);
        if (!activeTab) return;
        if (activeTab.kind === "project") {
          const hi = historyIndexRef.current;
          const isDirty =
            hi !== activeTab.savedHistoryIndex &&
            activeTab.savedHistoryIndex !== -1;
          if (isDirty) {
            setPendingAction(() => () => closeTab(activeTab.id));
            return;
          }
        }
        closeTab(activeTab.id);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== "Control") return;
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
  }, [setActiveTab, reopenClosedTab, closeTab]);

  const handleBarMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // React portals (Radix dropdowns, dialogs) bubble through the React tree
    // but their DOM nodes live outside this bar element. If the actual DOM target
    // is not inside the bar, it came from a portal — don't start dragging.
    if (!e.currentTarget.contains(e.target as Node)) return;
    getCurrentWindow().startDragging();
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggingIndex(index);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    // Stop the event from bubbling to the container's onDragOver, which would
    // otherwise overwrite dragOverIndex back to tabs.length on every move and
    // pin every drop to the far-right end.
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    const rect = e.currentTarget.getBoundingClientRect();
    setDragOverIndex(
      e.clientX < rect.left + rect.width / 2 ? index : index + 1
    );
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (draggingIndex !== null && dragOverIndex !== null) {
      let to = dragOverIndex;
      if (draggingIndex < dragOverIndex) to--;
      if (to !== draggingIndex) reorderTabs(draggingIndex, to);
    }
    setDraggingIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggingIndex(null);
    setDragOverIndex(null);
  };

  const showIndicator = (atIndex: number) => {
    if (draggingIndex === null || dragOverIndex !== atIndex) return false;
    if (dragOverIndex === draggingIndex || dragOverIndex === draggingIndex + 1)
      return false;
    return true;
  };

  const isMac = /Mac/.test(navigator.userAgent);

  const GAP_PX = 8;
  const MAX_TAB_PX = 176;
  const MIN_TAB_PX = 40;
  const ADD_BTN_PX = 36;
  const tabMaxWidth =
    containerWidth !== null && tabs.length > 0
      ? Math.max(
          MIN_TAB_PX,
          Math.min(
            MAX_TAB_PX,
            (containerWidth - ADD_BTN_PX - (tabs.length - 1) * GAP_PX) /
              tabs.length
          )
        )
      : MAX_TAB_PX;

  return (
    <>
      <div
        className={`relative flex h-10 shrink-0 items-center bg-muted ${isMac ? "pr-2 pl-[96px]" : "pr-[148px] pl-2"}`}
        onMouseDown={handleBarMouseDown}
      >
        <style>{`
          @keyframes tab-logo-bounce {
            0%   { transform: scale(1); }
            25%  { transform: scale(1.2); }
            50%  { transform: scale(0.9); }
            75%  { transform: scale(1.1); }
            90%  { transform: scale(0.97); }
            100% { transform: scale(1); }
          }
          .tab-logo-bounce { animation: tab-logo-bounce 0.5s cubic-bezier(0.36,0.07,0.19,0.97); }
        `}</style>

        {activeSeason && (
          <SnowfallBackground
            className="pointer-events-none h-[40px]"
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
              className="relative z-[1001] flex shrink-0 cursor-pointer items-center px-1.5 outline-none"
              onClick={() => setBounceKey((k) => k + 1)}
              onMouseDown={(e) => e.stopPropagation()}
              style={noDrag}
              type="button"
            >
              <BackstageMark
                className={`text-foreground opacity-70 transition-opacity hover:opacity-100 active:opacity-50 ${bounceKey > 0 ? "tab-logo-bounce" : ""}`}
                key={bounceKey}
                size={16}
              />
            </button>

            <div className="mx-1 h-4 w-px shrink-0 bg-border" />
          </>
        )}

        {/* Unified tab strip — page tabs and project tabs together, Chrome-style,
            with a trailing "+" that opens any page in its own tab. */}
        <div
          className={`relative z-[1001] flex min-w-0 flex-1 items-center gap-2 overflow-hidden ${containerWidth === null ? "invisible" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOverIndex(tabs.length);
          }}
          onDrop={handleDrop}
          ref={tabContainerRef}
        >
          {tabs.map((tab, index) => {
            const isActive = ctrlTabPendingId
              ? tab.id === ctrlTabPendingId
              : tab.id === activeTabId;
            const dirty = isTabDirty(tab);
            const isDragging = draggingIndex === index;
            const isExperimental =
              tab.kind === "page" && EXPERIMENTAL_PAGES.has(tab.page);
            const label = tabLabel(tab, PAGE_LABELS);

            return (
              <Fragment key={tab.id}>
                {showIndicator(index) && (
                  <div className="pointer-events-none h-5 w-0.5 shrink-0 rounded-full bg-primary" />
                )}
                <ContextMenu>
                  <ContextMenuTrigger asChild>
                    <div
                      className={`group relative z-[1001] flex h-8 min-w-10 flex-[0_1_auto] cursor-pointer select-none items-center gap-1.5 overflow-hidden rounded-md px-3 py-1 font-medium text-xs ${
                        isActive
                          ? "bg-background text-foreground"
                          : "text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
                      } ${isDragging ? "opacity-40" : ""}`}
                      draggable
                      onClick={() => {
                        sounds.click();
                        setActiveTab(tab.id);
                      }}
                      onDragEnd={handleDragEnd}
                      onDragOver={(e) => handleDragOver(e, index)}
                      onDragStart={(e) => handleDragStart(e, index)}
                      onDrop={handleDrop}
                      onMouseDown={(e) => e.stopPropagation()}
                      onPointerDown={(e) => {
                        if (e.button === 1) {
                          e.preventDefault();
                          e.stopPropagation();
                          handleCloseTab(tab);
                        }
                      }}
                      style={{ maxWidth: tabMaxWidth }}
                    >
                      <span className="flex size-3 shrink-0 items-center justify-center">
                        <TabIcon isActive={isActive} tab={tab} />
                      </span>
                      <span className="min-w-0 truncate">{label}</span>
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
                        onClose={() => handleCloseTab(tab)}
                      />
                    </div>
                  </ContextMenuTrigger>
                  <ContextMenuContent className="w-52">
                    <ContextMenuItem
                      onClick={() => {
                        sounds.click();
                        handleCloseTab(tab);
                      }}
                    >
                      <X className="mr-2 size-4" />
                      Close Tab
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
                      <div className="flex flex-col">
                        Reopen Closed Tab
                        {closedTabs.length > 0 && (
                          <span className="text-muted-foreground text-xs">
                            {tabLabel(closedTabs[0], PAGE_LABELS)}
                          </span>
                        )}
                      </div>
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              </Fragment>
            );
          })}
          {showIndicator(tabs.length) && (
            <div className="pointer-events-none h-5 w-0.5 shrink-0 rounded-full bg-primary" />
          )}

          {/* New-tab button — opens any page as its own tab */}
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Open a new tab"
              className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:bg-foreground/[0.06] data-[state=open]:bg-foreground/[0.06]"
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
        </div>

        <RecordButton className="ml-2" />

        {assistant && (
          <button
            aria-pressed={assistant.open}
            className={`relative z-[1001] ml-2 flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 font-medium text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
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

      <AlertDialog
        onOpenChange={(open) => {
          if (!open) setPendingAction(null);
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
