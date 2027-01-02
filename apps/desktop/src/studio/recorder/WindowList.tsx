import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import { AppWindow, Check, RefreshCw, Search } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Skeleton } from "@/components/shared/loading-skeleton";
import { SAMPLE_WINDOWS } from "@/lib/skeleton-samples";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import type { CaptureWindow } from "@/studio/lib/native";
import { filterWindows } from "@/studio/recorder/recording-math";

interface WindowListProps {
  windows: readonly CaptureWindow[];
  loading: boolean;
  error: string | null;
  selectedId: string | null;
  onSelect: (windowId: string) => void;
  onRefresh: () => void;
  height?: number;
  disabled?: boolean;
}

/** Searchable list of open windows. */
export const WindowList = ({
  windows,
  loading,
  error,
  selectedId,
  onSelect,
  onRefresh,
  height = 208,
  disabled = false,
}: WindowListProps) => {
  const [query, setQuery] = useState("");
  const visible = useMemo(
    () => filterWindows(windows, query),
    [windows, query]
  );

  // Until the first list comes in, sample rows are measured into a skeleton.
  const waiting = loading && windows.length === 0;
  const shown = waiting ? SAMPLE_WINDOWS : visible;

  let body: ReactNode;
  if (error) {
    body = (
      <p
        className="px-3 py-6 text-center text-destructive text-xs"
        role="alert"
      >
        {error}
      </p>
    );
  } else if (!waiting && visible.length === 0) {
    body = (
      <p className="px-3 py-10 text-center text-muted-foreground text-xs">
        {windows.length === 0 ? "No windows to record." : "No window matches."}
      </p>
    );
  } else {
    body = (
      <Skeleton label="Loading windows" loading={waiting}>
        <ul className="flex flex-col gap-0.5 p-1">
          {shown.map((item) => {
            const selected = item.id === selectedId;
            return (
              <li key={item.id}>
                <button
                  aria-pressed={selected}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition-colors disabled:opacity-50",
                    selected
                      ? "bg-primary/12 text-foreground"
                      : "hover:bg-muted"
                  )}
                  disabled={disabled}
                  onClick={() => {
                    if (!selected) {
                      sounds.click();
                      onSelect(item.id);
                    }
                  }}
                  type="button"
                >
                  <span
                    className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-xl",
                      selected
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {selected ? (
                      <Check aria-hidden="true" className="size-4" />
                    ) : (
                      <AppWindow aria-hidden="true" className="size-4" />
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium text-sm">
                      {item.title || item.appName}
                    </span>
                    <span className="truncate text-muted-foreground text-xs">
                      {item.appName}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                    {item.width} x {item.height}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Skeleton>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="Search windows"
            className="h-8 pl-8 text-sm"
            disabled={disabled}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search windows"
            type="search"
            value={query}
          />
        </div>
        <Button
          aria-label="Refresh the window list"
          disabled={disabled || loading}
          onClick={() => {
            sounds.click();
            onRefresh();
          }}
          size="icon-sm"
          title="Refresh"
          variant="ghost"
        >
          <RefreshCw className={cn(loading && "animate-spin")} />
        </Button>
      </div>
      <div
        className="in-drawer:touch-pan-y overflow-y-auto rounded-3xl bg-muted/40"
        style={{ height: height - 40 }}
      >
        {body}
      </div>
    </div>
  );
};
