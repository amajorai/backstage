import { Loader2, X } from "lucide-react";
import type { ReactNode } from "react";
import { VirtuosoGrid } from "react-virtuoso";
import { EmptyState } from "@/components/gallery/EmptyState";
import { gridComponents } from "@/components/gallery/VirtuosoGridComponents";
import { RestorableItemCard } from "@/components/restorable/RestorableItemCard";
import { RestorableToolbar } from "@/components/restorable/RestorableToolbar";
import type {
  RestorableItem,
  RestorableMode,
  ToolbarAction,
} from "@/components/restorable/restorable-mode";
import type { RestorablePageState } from "@/components/restorable/use-restorable-page";
import { PageLayout } from "@/components/shared/PageLayout";
import { SelectionBoxOverlay } from "@/components/shared/SelectionBoxOverlay";
import { useDragSelection } from "@/hooks/use-drag-selection";
import { useShortcuts } from "@/hooks/use-shortcuts";
import { GRID_COLUMNS } from "@/lib/grid-columns";
import type { Shortcut } from "@/lib/shortcut-match";

interface RestorablePageProps<T extends RestorableItem> {
  mode: RestorableMode<T>;
  page: RestorablePageState;
  isLoaded: boolean;
  /** Every item of the page (select all and the empty state use these). */
  items: T[];
  /** The items left after the folder filter and the search. */
  visibleItems: T[];
  onBack: () => void;
  onRestore: (item: T) => void;
  onDelete?: (item: T) => void;
  /** Toolbar actions on the selection; their shortcuts work while something is selected. */
  selectionActions: ToolbarAction[];
  /** Toolbar actions on the whole page; their shortcuts work while the page has items. */
  actions: ToolbarAction[];
  navExtras?: ReactNode;
  /** The page's dialogs. */
  children?: ReactNode;
}

function toShortcuts(actions: ToolbarAction[], when: boolean): Shortcut[] {
  return actions.flatMap(({ shortcut, onClick }) =>
    shortcut ? [{ ...shortcut, when, run: onClick }] : []
  );
}

/** The Archive and Trash page: item grid with drag selection, toolbar and shortcuts. */
export function RestorablePage<T extends RestorableItem>({
  mode,
  page,
  isLoaded,
  items,
  visibleItems,
  onBack,
  onRestore,
  onDelete,
  selectionActions,
  actions,
  navExtras,
  children,
}: RestorablePageProps<T>) {
  const { isSelectionMode, selectedIds } = page;
  const { selectionBox, containerRef, scrollerRef, handleMouseDown } =
    useDragSelection({
      dataAttribute: mode.idAttribute,
      isSelectionMode,
      onEnableSelectionMode: page.enterSelectionMode,
      onSelectionChange: page.selectIds,
      onClearSelection: () => page.selectIds([]),
    });

  useShortcuts([
    { keys: ["Escape"], when: isSelectionMode, run: page.exitSelectionMode },
    {
      keys: ["a"],
      mod: true,
      when: isSelectionMode,
      run: () => page.selectIds(items.map((item) => item.id)),
    },
    ...toShortcuts(selectionActions, isSelectionMode && selectedIds.size > 0),
    ...toShortcuts(actions, items.length > 0),
  ]);

  const Icon = mode.icon;
  let body: ReactNode;
  if (!isLoaded) {
    body = (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="size-8 animate-spin text-muted-foreground" />
      </div>
    );
  } else if (items.length === 0) {
    body = (
      <EmptyState
        description={mode.emptyDescription}
        icon={<Icon className="size-10" />}
        title={mode.emptyTitle}
      />
    );
  } else if (visibleItems.length === 0 && mode.showNoResults) {
    body = (
      <EmptyState
        action={{
          icon: <X className="size-4" />,
          label: "Clear Search",
          onClick: () => page.setSearchQuery(""),
        }}
        description="No items match your search"
        icon={<Icon className="size-10" />}
        title="No results"
      />
    );
  } else {
    body = (
      <div
        className="absolute inset-0 overflow-hidden"
        onMouseDown={handleMouseDown}
        ref={containerRef}
      >
        <SelectionBoxOverlay box={selectionBox} />
        <VirtuosoGrid
          components={gridComponents}
          itemContent={(index) => {
            const item = visibleItems[index];
            return (
              <RestorableItemCard
                isSelected={selectedIds.has(item.id)}
                isSelectionMode={isSelectionMode}
                item={item}
                key={item.id}
                mode={mode}
                onClick={() => {
                  if (isSelectionMode) {
                    page.toggleSelected(item.id);
                  }
                }}
                onDelete={onDelete}
                onRestore={onRestore}
              />
            );
          }}
          listClassName={GRID_COLUMNS[page.viewMode]}
          overscan={600}
          scrollerRef={(ref) => {
            scrollerRef.current = ref as HTMLDivElement;
          }}
          style={{ height: "100%", width: "100%" }}
          totalCount={visibleItems.length}
        />
      </div>
    );
  }

  return (
    <>
      <PageLayout
        toolbar={
          <RestorableToolbar
            actions={actions}
            hasItems={items.length > 0}
            mode={mode}
            navExtras={navExtras}
            onBack={onBack}
            page={page}
            selectionActions={selectionActions}
            visibleCount={visibleItems.length}
          />
        }
      >
        <div className="relative flex-1 select-none">{body}</div>
      </PageLayout>
      {children}
    </>
  );
}
