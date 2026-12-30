import {
  Credenza,
  CredenzaAction,
  CredenzaCancel,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { MessageCircle } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { BackstageMark } from "@/components/backstage-mark";
import {
  AllTabsMenu,
  NewTabMenu,
} from "@/components/editor/tab-bar/new-tab-menu";
import { SplitMenu } from "@/components/editor/tab-bar/split-menu";
import {
  DragGhost,
  dragStyle,
  noDrag,
  TabChip,
} from "@/components/editor/tab-bar/tab-chip";
import { TabMenu } from "@/components/editor/tab-bar/tab-menu";
import { useStripOverflow } from "@/components/editor/tab-bar/use-strip-overflow";
import { useTabShortcuts } from "@/components/editor/tab-bar/use-tab-shortcuts";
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
import { useTabStripDrag } from "@/components/tabs/use-tab-strip-drag";
import * as sounds from "@/lib/sounds";
import { useLiveHistoryIndexes } from "@/stores/editor-store-registry";
import { visibleTabIds } from "@/stores/tab-splits";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import {
  isTabDirty,
  type PageId,
  type TabEntry,
  useTabsStore,
} from "@/stores/use-tabs-store";
import { RecordButton } from "@/studio/components/record-button";

const MAC_AGENT = /Mac/;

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
  const barRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);

  const tabs = useTabsStore((s) => s.tabs);
  const splits = useTabsStore((s) => s.splits);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  const setActiveTab = useTabsStore((s) => s.setActiveTab);
  const closeTab = useTabsStore((s) => s.closeTab);
  const closeOtherTabs = useTabsStore((s) => s.closeOtherTabs);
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

  // Tabs that were already open do not play the opening animation again
  // when a drag moves them in or out of a bracket.
  const seenTabIds = useRef(new Set(tabs.map((t) => t.id)));
  const enteringIds = tabs
    .filter((t) => !seenTabIds.current.has(t.id))
    .map((t) => t.id);
  useEffect(() => {
    seenTabIds.current = new Set(tabs.map((t) => t.id));
  }, [tabs]);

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

  const ctrlTabPendingId = useTabShortcuts({
    historyIndexes,
    onDirtyClose: (close) => setPendingAction(() => close),
  });
  const shownId = ctrlTabPendingId ?? activeTabId;

  const { measureOverflow, overflow } = useStripOverflow(stripRef, segments);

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
    // is not inside the bar, it came from a portal, so don't start dragging.
    if (!e.currentTarget.contains(e.target as Node)) {
      return;
    }
    getCurrentWindow().startDragging();
  };

  const isMac = MAC_AGENT.test(navigator.userAgent);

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
      menu={
        <TabMenu
          onClose={handleCloseTab}
          onCloseOthers={handleCloseOtherTabs}
          shownIds={shownIds}
          tab={tab}
        />
      }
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
              aria-hidden="true"
              className="bs-over-drag relative flex shrink-0 cursor-pointer items-center px-1.5 outline-none"
              onClick={() => setBounceKey((k) => k + 1)}
              onMouseDown={(e) => e.stopPropagation()}
              style={noDrag}
              tabIndex={-1}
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

          <NewTabMenu onPageChange={onPageChange} />

          {/* Every open tab by name, once the strip has to scroll */}
          {overflow.scrolls && <AllTabsMenu />}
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

      <Credenza
        onOpenChange={(open) => {
          if (!open) {
            setPendingAction(null);
          }
        }}
        open={pendingAction !== null}
        variant="alert"
      >
        <CredenzaContent>
          <CredenzaHeader>
            <CredenzaTitle>Unsaved Changes</CredenzaTitle>
            <CredenzaDescription>
              You have unsaved changes. Discard them and continue, or cancel to
              go back and save first.
            </CredenzaDescription>
          </CredenzaHeader>
          <CredenzaFooter>
            <CredenzaCancel onClick={() => sounds.click()}>
              Cancel
            </CredenzaCancel>
            <CredenzaAction
              onClick={() => {
                sounds.click();
                pendingAction?.();
                setPendingAction(null);
              }}
            >
              Discard
            </CredenzaAction>
          </CredenzaFooter>
        </CredenzaContent>
      </Credenza>
    </>
  );
}
