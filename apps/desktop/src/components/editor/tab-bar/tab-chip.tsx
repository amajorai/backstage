// One tab in the strip: its icon, name, dot and close button.
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@repo/ui/context-menu";
import {
  Clapperboard,
  Compass,
  File,
  GalleryHorizontal,
  GitBranch,
  Settings,
  Sparkles,
  SwatchBook,
  Trash2,
  Tv2,
  X,
} from "lucide-react";
import type {
  CSSProperties,
  ReactNode,
  PointerEvent as ReactPointerEvent,
} from "react";
import type { StripDrag } from "@/components/tabs/use-tab-strip-drag";
import { useTabDragStore } from "@/components/workspace/tab-drag";
import { click as playClick } from "@/lib/sounds";
import { tabLabel } from "@/stores/tab-descriptors";
import type { PageId, TabEntry } from "@/stores/use-tabs-store";

export const PAGE_LABELS: Record<PageId, string> = {
  gallery: "Home",
  "ai-generate": "Generate",
  "ai-projects": "Sessions",
  styles: "Styles",
  trash: "Trash",
  archive: "Archive",
  settings: "Settings",
  explore: "Discovery",
  "my-channel": "My Channel",
};

export const PAGE_ICONS: Record<PageId, ReactNode> = {
  gallery: <GalleryHorizontal className="size-3 shrink-0" />,
  "ai-generate": <Sparkles className="size-3 shrink-0" />,
  "ai-projects": <GitBranch className="size-3 shrink-0" />,
  styles: <SwatchBook className="size-3 shrink-0" />,
  trash: <Trash2 className="size-3 shrink-0" />,
  archive: <File className="size-3 shrink-0" />,
  settings: <Settings className="size-3 shrink-0" />,
  explore: <Compass className="size-3 shrink-0" />,
  "my-channel": <Tv2 className="size-3 shrink-0" />,
};

export const noDrag = { WebkitAppRegion: "no-drag" } as CSSProperties;

export const labelOf = (tab: TabEntry): string => tabLabel(tab, PAGE_LABELS);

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
        <span className="size-1.5 rounded-full bg-amber-400 pointer-coarse:opacity-0 transition-opacity group-focus-within:opacity-0 group-hover:opacity-0" />
      )}
      <button
        aria-label={`Close ${label}`}
        className={`absolute inset-0 flex items-center justify-center rounded pointer-coarse:opacity-100 transition-opacity hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 ${resting}`}
        onClick={(e) => {
          e.stopPropagation();
          playClick();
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
export function TabIcon({ tab, strong }: { tab: TabEntry; strong: boolean }) {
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
export const dragStyle = (
  drag: StripDrag | null,
  key: string
): CSSProperties => {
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

export function TabChip({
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

/** The tab under the pointer while it is dragged over the workspace. */
export function DragGhost({ tabs }: { tabs: TabEntry[] }) {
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
