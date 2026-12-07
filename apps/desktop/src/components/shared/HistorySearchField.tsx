// biome-ignore-all lint/style/useFilenamingConvention: the desktop components are PascalCase files; renaming this one pulls RestorableToolbar, RestorablePage, ArchivePage, TrashPage and App.tsx into an unrelated change
import { Loader2, Search, X } from "lucide-react";
import { type RefObject, useRef, useState } from "react";
import { SearchHistoryDropdown } from "@/components/search-history-dropdown";
import { useSearchHistory } from "@/hooks/use-search-history";
import { isComposing } from "@/lib/shortcut-match";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import type { SearchHistoryContext } from "@/stores/use-search-history-store";

interface HistorySearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Saved searches to suggest (Tab completes the ghost text). None when unset. */
  history?: SearchHistoryContext;
  /**
   * Enter and picking a history entry submit the trimmed query, which is then
   * saved to history. Without it, picking an entry just fills the field and
   * the query is saved when the field loses focus.
   */
  onSubmit?: (query: string) => void;
  /** Shows a clear button while there is a query. */
  onClear?: () => void;
  /** Result count badge, shown while the field is empty and the count is above 0. */
  count?: number;
  /** Draws the count as a round pill (the gallery) instead of a square tag. */
  pillCount?: boolean;
  /** Swaps the search icon for a spinner. */
  busy?: boolean;
  /** Escape clears the query, a second Escape leaves the field. */
  escapeClears?: boolean;
  className?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
}

/** The toolbar search box with saved-search dropdown, ghost completion, clear button and count. */
export function HistorySearchField({
  value,
  onChange,
  placeholder,
  history,
  onSubmit,
  onClear,
  count = 0,
  pillCount = false,
  busy = false,
  escapeClears = false,
  className,
  inputRef: externalRef,
}: HistorySearchFieldProps) {
  const [focused, setFocused] = useState(false);
  const ownRef = useRef<HTMLInputElement>(null);
  const inputRef = externalRef ?? ownRef;
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { suggestion, ghostText, items, save, remove, clear } =
    useSearchHistory(history, value);

  const cancelBlur = () => {
    if (blurTimerRef.current) {
      clearTimeout(blurTimerRef.current);
    }
  };

  const submit = (query: string) => {
    const q = query.trim();
    if (!(onSubmit && q)) {
      return;
    }
    save(q);
    setFocused(false);
    onSubmit(q);
  };

  const pickHistory = (query: string) => {
    cancelBlur();
    if (onSubmit) {
      submit(query);
      return;
    }
    onChange(query);
    setFocused(false);
  };

  const handleClear = () => {
    playClick();
    cancelBlur();
    onClear?.();
    setFocused(true);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isComposing(e)) {
      return;
    }
    if (e.key === "Tab" && ghostText) {
      e.preventDefault();
      onChange(suggestion);
    } else if (e.key === "Enter") {
      submit(value);
    } else if (e.key === "Escape" && escapeClears) {
      e.preventDefault();
      if (value) {
        onChange("");
      } else {
        inputRef.current?.blur();
      }
    }
  };

  return (
    <div
      className={cn(
        "relative h-8 w-72 rounded-md bg-background transition-all focus-within:w-96 focus-within:ring-1 focus-within:ring-primary/20",
        className
      )}
    >
      {focused && items.length > 0 && (
        <SearchHistoryDropdown
          items={items}
          onClearAll={clear}
          onRemove={remove}
          onSelect={pickHistory}
        />
      )}
      {ghostText && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 flex items-center overflow-hidden pr-8 pl-9"
        >
          <span className="invisible shrink-0 whitespace-pre text-sm">
            {value}
          </span>
          <span className="shrink-0 whitespace-pre text-muted-foreground/40 text-sm">
            {ghostText}
          </span>
        </div>
      )}
      {busy ? (
        <Loader2 className="absolute top-1/2 left-3 size-4 -translate-y-1/2 animate-spin text-primary/60" />
      ) : (
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground/50" />
      )}
      <input
        className="absolute inset-0 h-full w-full rounded-md border-none bg-transparent pr-8 pl-9 text-foreground text-sm outline-none placeholder:text-muted-foreground/60"
        onBlur={() => {
          blurTimerRef.current = setTimeout(() => setFocused(false), 150);
          if (!onSubmit) {
            save(value);
          }
        }}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => {
          cancelBlur();
          setFocused(true);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        ref={inputRef}
        type="text"
        value={value}
      />
      {onClear && value ? (
        <button
          aria-label="Clear search"
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
          onClick={handleClear}
          type="button"
        >
          <X className="size-3.5" />
        </button>
      ) : (
        !value &&
        count > 0 && (
          <span
            className={cn(
              "absolute top-1/2 right-2 -translate-y-1/2 bg-primary/10 px-1.5 font-bold text-[10px] text-primary",
              pillCount
                ? "inline-flex h-5 items-center rounded-3xl"
                : "rounded py-0.5"
            )}
          >
            {count}
          </span>
        )
      )}
    </div>
  );
}
