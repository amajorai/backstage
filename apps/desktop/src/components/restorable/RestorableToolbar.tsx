import { Button } from "@repo/ui/button";
import { Loader2, X } from "lucide-react";
import type { ReactNode } from "react";
import type {
  RestorableItem,
  RestorableMode,
  ToolbarAction,
} from "@/components/restorable/restorable-mode";
import type { RestorablePageState } from "@/components/restorable/use-restorable-page";
import { HistorySearchField } from "@/components/shared/HistorySearchField";
import { PageNav } from "@/components/shared/PageNav";
import { TooltipButton } from "@/components/shared/TooltipButton";
import * as sounds from "@/lib/sounds";

interface RestorableToolbarProps<T extends RestorableItem> {
  mode: RestorableMode<T>;
  page: RestorablePageState;
  hasItems: boolean;
  visibleCount: number;
  onBack: () => void;
  /** Shown in selection mode, after the selected count. */
  selectionActions: ToolbarAction[];
  /** Shown left of Select while the page has items. */
  actions: ToolbarAction[];
  /** Extra controls after the view mode buttons (archive folder tabs). */
  navExtras?: ReactNode;
}

function ActionButton({
  action,
  disabled,
  busy,
}: {
  action: ToolbarAction;
  disabled?: boolean;
  busy: boolean;
}) {
  const Icon = busy && action.showsProgress ? Loader2 : action.icon;
  return (
    <TooltipButton
      className={
        action.destructive ? "text-destructive hover:text-destructive" : ""
      }
      disabled={disabled}
      onClick={action.onClick}
      size="sm"
      sound={action.destructive ? "delete" : "click"}
      tooltip={action.tooltip}
      variant="ghost"
    >
      <Icon
        className={
          Icon === Loader2 ? "mr-2 size-4 animate-spin" : "mr-2 size-4"
        }
      />
      {action.label}
    </TooltipButton>
  );
}

/** Bottom toolbar of the Archive and Trash pages, with its selection mode variant. */
export function RestorableToolbar<T extends RestorableItem>({
  mode,
  page,
  hasItems,
  visibleCount,
  onBack,
  selectionActions,
  actions,
  navExtras,
}: RestorableToolbarProps<T>) {
  if (page.isSelectionMode) {
    const count = page.selectedIds.size;
    return (
      <div className="flex flex-1 items-center justify-center gap-4">
        <div className="flex items-center gap-2">
          <Button
            aria-label="Clear Selection"
            onClick={() => {
              sounds.click();
              page.exitSelectionMode();
            }}
            size="icon-sm"
            title="Clear selection"
            variant="ghost"
          >
            <X className="size-4" />
          </Button>
          <span className="font-medium text-sm">{count} selected</span>
        </div>
        <div className="h-4 w-px bg-border" />
        {selectionActions.map((action) => (
          <ActionButton
            action={action}
            busy={page.isProcessing}
            disabled={page.isProcessing || count === 0}
            key={action.label}
          />
        ))}
      </div>
    );
  }

  return (
    <>
      <PageNav
        onBack={onBack}
        viewMode={{ value: page.viewMode, onChange: page.setViewMode }}
      >
        {navExtras}
      </PageNav>

      <div className="absolute left-1/2 -translate-x-1/2">
        <HistorySearchField
          count={visibleCount}
          history={mode.history}
          onChange={page.setSearchQuery}
          onClear={() => page.setSearchQuery("")}
          placeholder={mode.searchPlaceholder}
          value={page.searchQuery}
        />
      </div>

      <div className="ml-auto flex items-center gap-2">
        {hasItems && (
          <>
            {actions.map((action) => (
              <ActionButton action={action} busy={false} key={action.label} />
            ))}
            <div className="h-4 w-px bg-border" />
          </>
        )}
        <Button
          aria-label={mode.selectAriaLabel}
          onClick={() => {
            sounds.click();
            page.enterSelectionMode();
          }}
          size="sm"
          variant="ghost"
        >
          Select
        </Button>
      </div>
    </>
  );
}
