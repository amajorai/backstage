import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Shortcut } from "@/lib/shortcut-match";
import type { SearchHistoryContext } from "@/stores/use-search-history-store";

/** What the shared page needs from an archived or trashed project. */
export interface RestorableItem {
  id: string;
  name: string;
}

/** The fixed differences between the Archive and the Trash page. */
export interface RestorableMode<T extends RestorableItem> {
  /** Card attribute that drag selection reads the item id from. */
  idAttribute: string;
  /** Empty state icon and the card placeholder when there is no preview. */
  icon: LucideIcon;
  emptyTitle: string;
  emptyDescription: string;
  /** Show "No results" with a Clear Search button when the search matches nothing. */
  showNoResults: boolean;
  searchPlaceholder: string;
  /** Saved searches context, when the page keeps search history. */
  history?: SearchHistoryContext;
  /** Accessible name of the Select button, when it needs one. */
  selectAriaLabel?: string;
  /** Storage key of the persisted grid view mode. */
  viewModeKey: string;
  /** Line under the item name on its card. */
  subtitle: (item: T) => ReactNode;
  loadPreview: (id: string) => Promise<string | null>;
}

/** A toolbar button that may also have a keyboard shortcut. */
export interface ToolbarAction {
  label: string;
  icon: LucideIcon;
  tooltip: string;
  onClick: () => void;
  /** Red text and the delete sound. */
  destructive?: boolean;
  /** Shows a spinner instead of the icon while a batch action runs. */
  showsProgress?: boolean;
  shortcut?: Omit<Shortcut, "run" | "when">;
}
