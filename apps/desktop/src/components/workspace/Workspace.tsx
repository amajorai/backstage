// The area the tabs show, under the floating header. Every tab that is on screen gets a pane; a
// split shows several at once. Panes are siblings placed by CSS only, so
// starting, changing or ending a split never remounts what is inside them.

import {
  type CSSProperties,
  createContext,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PaneTabContext } from "@/components/workspace/pane-tab";
import {
  paneDropTargetAt,
  useTabDragStore,
  workspaceElement,
} from "@/components/workspace/tab-drag";
import {
  axisCss,
  computeSplitLayout,
  type DividerSpec,
  FULL_PANE_RECT,
  type PaneRect,
  resizeAtDivider,
} from "@/lib/split-layout";
import { findSplit, type SplitGroup } from "@/stores/tab-splits";
import { useTabsStore } from "@/stores/use-tabs-store";

interface WorkspaceLayout {
  /** The place of each tab on screen. Tabs without an entry are hidden. */
  rects: Map<string, PaneRect>;
  activeTabId: string | null;
  /** The split on screen, if the active tab is in one. */
  split: SplitGroup | undefined;
}

const LayoutContext = createContext<WorkspaceLayout>({
  rects: new Map(),
  activeTabId: null,
  split: undefined,
});

/** The tabs on screen and where they sit. */
export const useWorkspaceLayout = (): WorkspaceLayout =>
  useContext(LayoutContext);

/**
 * Pages whose content scrolls under the floating header. Each keeps the room
 * for the header inside its own scroll area (see islands.css).
 */
export const UNDER_HEADER_PAGES: ReadonlySet<string> = new Set([
  "trash",
  "archive",
  "ai-projects",
  "styles",
  "explore",
  "my-channel",
]);

const isAtTop = (rect: PaneRect): boolean =>
  rect.top.frac === 0 && rect.top.px === 0;

interface WorkspacePaneProps {
  /** The tab this pane shows. Null or an off-screen tab keeps it hidden. */
  tabId: string | null | undefined;
  /**
   * The page scrolls under the floating header and keeps the room for it
   * inside its own scroll area. Without it the pane starts below the header.
   */
  underHeader?: boolean;
  children: ReactNode;
}

/**
 * One tab's place in the workspace. Hidden panes stay mounted with
 * `display: none`, so a tab keeps its scroll position, undo history and
 * playhead while another tab is in front.
 */
export function WorkspacePane({
  tabId,
  underHeader = false,
  children,
}: WorkspacePaneProps) {
  const { rects, activeTabId, split } = useWorkspaceLayout();
  const rect = tabId ? rects.get(tabId) : undefined;
  const focused = Boolean(tabId) && tabId === activeTabId;
  const shared = Boolean(split) && Boolean(rect);
  const style: CSSProperties = rect
    ? {
        left: axisCss(rect.left),
        top: axisCss(rect.top),
        width: axisCss(rect.width),
        height: axisCss(rect.height),
      }
    : { display: "none" };
  return (
    <div
      className={`bs-pane absolute flex min-h-0 min-w-0 flex-col ${
        rect && !isAtTop(rect) ? "pt-1" : ""
      }`}
      data-pane-focused={focused ? "true" : undefined}
      data-pane-tab={tabId ?? undefined}
      data-pane-top={rect && isAtTop(rect) ? "true" : undefined}
      data-under-header={underHeader ? "true" : undefined}
      // A press anywhere in a pane gives it the focus, before the press
      // reaches what is inside.
      onPointerDownCapture={() => {
        if (tabId && rect && !focused) {
          useTabsStore.getState().setActiveTab(tabId);
        }
      }}
      style={style}
    >
      <PaneTabContext.Provider value={tabId ?? null}>
        {children}
      </PaneTabContext.Provider>
      {shared && (
        <div
          aria-hidden="true"
          className={`bs-pane-focus pointer-events-none absolute inset-x-1 bottom-1 z-20 rounded-xl ${
            rect && !isAtTop(rect) ? "top-1" : "top-0"
          }`}
          data-focused={focused ? "true" : undefined}
        />
      )}
    </div>
  );
}

interface DividerDrag {
  spec: DividerSpec;
  startSizes: number[];
  startPosition: number;
  mainAxisPixels: number;
}

/** The borders between panes: drag to resize, double-click to even out. */
function SplitDividers({
  split,
  containerRef,
  onDraggingChange,
}: {
  split: SplitGroup;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onDraggingChange: (dragging: boolean) => void;
}) {
  const dividers = useMemo(
    () => computeSplitLayout(split.root).dividers,
    [split.root]
  );
  const drag = useRef<DividerDrag | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const splitId = split.id;

  const onMove = useCallback(
    (event: PointerEvent) => {
      const current = drag.current;
      if (!current) {
        return;
      }
      const position =
        current.spec.orientation === "columns" ? event.clientX : event.clientY;
      useTabsStore
        .getState()
        .setSplitSizes(
          splitId,
          current.spec.path,
          resizeAtDivider(
            current.startSizes,
            current.spec.boundary,
            position - current.startPosition,
            current.mainAxisPixels
          ),
          { persist: false }
        );
    },
    [splitId]
  );

  const endDrag = useCallback(() => {
    if (!drag.current) {
      return;
    }
    drag.current = null;
    setActiveKey(null);
    onDraggingChange(false);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", endDrag);
    // A cancelled pointer never sends pointerup; without this the page would
    // keep the resize cursor.
    window.removeEventListener("pointercancel", endDrag);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    useTabsStore
      .getState()
      .savePersistedTabs()
      .catch(() => undefined);
  }, [onMove, onDraggingChange]);

  useEffect(() => endDrag, [endDrag]);

  const beginDrag = (
    spec: DividerSpec,
    key: string,
    event: ReactPointerEvent
  ) => {
    const box = containerRef.current?.getBoundingClientRect();
    if (!box || event.button !== 0) {
      return;
    }
    event.preventDefault();
    const columns = spec.orientation === "columns";
    const container = columns ? box.width : box.height;
    drag.current = {
      spec,
      startSizes: [...spec.sizes],
      startPosition: columns ? event.clientX : event.clientY,
      mainAxisPixels: spec.mainAxis.frac * container + spec.mainAxis.px,
    };
    setActiveKey(key);
    onDraggingChange(true);
    document.body.style.cursor = columns ? "col-resize" : "row-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
  };

  return (
    <>
      {dividers.map((spec) => {
        const key = `${spec.path.join(".")}:${spec.boundary}`;
        const columns = spec.orientation === "columns";
        return (
          <button
            aria-label={
              columns
                ? "Resize panes left and right"
                : "Resize panes up and down"
            }
            className={`bs-divider group/divider absolute z-30 flex items-center justify-center outline-none ${
              columns
                ? "-ml-1.5 w-3 cursor-col-resize"
                : "-mt-1.5 h-3 cursor-row-resize"
            }`}
            data-active={activeKey === key ? "true" : undefined}
            data-orientation={spec.orientation}
            key={key}
            onDoubleClick={() => useTabsStore.getState().equalizeSplit(splitId)}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 0.1 : 0.02;
              const back = columns ? "ArrowLeft" : "ArrowUp";
              const forward = columns ? "ArrowRight" : "ArrowDown";
              if (event.key !== back && event.key !== forward) {
                return;
              }
              event.preventDefault();
              useTabsStore
                .getState()
                .setSplitSizes(
                  splitId,
                  spec.path,
                  resizeAtDivider(
                    spec.sizes,
                    spec.boundary,
                    event.key === back ? -step : step,
                    1
                  )
                );
            }}
            onPointerDown={(event) => beginDrag(spec, key, event)}
            style={{
              left: axisCss(spec.rect.left),
              top: axisCss(spec.rect.top),
              width: columns ? undefined : axisCss(spec.rect.width),
              height: columns ? axisCss(spec.rect.height) : undefined,
              touchAction: "none",
            }}
            title="Drag to resize. Double-click to even out."
            type="button"
          >
            <span
              aria-hidden="true"
              className={`bs-divider-grip rounded-full ${
                columns ? "h-9 w-1" : "h-1 w-9"
              }`}
            />
          </button>
        );
      })}
    </>
  );
}

const DROP_LABELS = {
  center: "Swap panes",
  left: "Show on the left",
  right: "Show on the right",
  up: "Show on top",
  down: "Show below",
} as const;

/** Shows where a dragged tab would land while it is over the workspace. */
function DropPreview() {
  const draggingId = useTabDragStore((state) => state.draggingId);
  const overWorkspace = useTabDragStore((state) => state.overWorkspace);
  const x = useTabDragStore((state) => state.x);
  const y = useTabDragStore((state) => state.y);
  if (!(draggingId && overWorkspace)) {
    return null;
  }
  const target = paneDropTargetAt(draggingId, x, y);
  if (!target) {
    return null;
  }
  const { preview } = target;
  return (
    <div
      aria-hidden="true"
      className="bs-drop-preview pointer-events-none absolute z-40 flex items-center justify-center rounded-xl"
      data-drop-zone={target.zone}
      style={{
        left: preview.left + 4,
        top: preview.top + 2,
        width: Math.max(0, preview.width - 8),
        height: Math.max(0, preview.height - 6),
      }}
    >
      <span className="bs-drop-label rounded-full px-3 py-1 font-medium text-xs">
        {DROP_LABELS[target.zone]}
      </span>
    </div>
  );
}

/**
 * The container of every pane. Children are `WorkspacePane`s; the workspace
 * adds the dividers of the split on screen and the drop preview of a tab
 * drag.
 */
export function Workspace({ children }: { children: ReactNode }) {
  const splits = useTabsStore((state) => state.splits);
  const activeTabId = useTabsStore((state) => state.activeTabId);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [resizing, setResizing] = useState(false);
  const dragging = useTabDragStore((state) => state.draggingId !== null);

  const layout = useMemo<WorkspaceLayout>(() => {
    const split = findSplit(splits, activeTabId);
    const rects = split
      ? computeSplitLayout(split.root).panes
      : new Map(activeTabId ? [[activeTabId, FULL_PANE_RECT]] : []);
    return { rects, activeTabId, split };
  }, [splits, activeTabId]);

  const setContainer = useCallback((element: HTMLDivElement | null) => {
    containerRef.current = element;
    workspaceElement.current = element;
  }, []);

  return (
    <LayoutContext.Provider value={layout}>
      <div
        className="bs-workspace relative min-h-0 flex-1 overflow-hidden"
        data-resizing={resizing ? "true" : undefined}
        data-split={layout.split ? "true" : undefined}
        data-tab-dragging={dragging ? "true" : undefined}
        ref={setContainer}
      >
        {children}
        {layout.split && (
          <SplitDividers
            containerRef={containerRef}
            onDraggingChange={setResizing}
            split={layout.split}
          />
        )}
        <DropPreview />
      </div>
    </LayoutContext.Provider>
  );
}
