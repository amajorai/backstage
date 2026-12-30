// Which pages of a design an export covers.
import { Input } from "@repo/ui/input";
import { Label } from "@repo/ui/label";
import { RadioGroup, RadioGroupItem } from "@repo/ui/radio-group";
import { useState } from "react";
import {
  currentPageScopeLabel,
  formatPageSelection,
  type PageScope,
  parsePageRange,
} from "@/lib/export-options";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface ExportPageScopeProps {
  currentPageIndex: number;
  onScopeChange: (scope: PageScope) => void;
  onSelectedIndicesChange: (indices: number[]) => void;
  pageCount: number;
  scope: PageScope;
  selectedIndices: number[];
}

export function ExportPageScope({
  currentPageIndex,
  onScopeChange,
  onSelectedIndicesChange,
  pageCount,
  scope,
  selectedIndices,
}: ExportPageScopeProps) {
  // What the user typed; it follows the page buttons as well.
  const [customRange, setCustomRange] = useState(() =>
    formatPageSelection(selectedIndices)
  );
  const pageNumbers = Array.from({ length: pageCount }, (_, i) => i + 1);
  const scopes: { label: string; value: PageScope }[] = [
    { label: currentPageScopeLabel(currentPageIndex), value: "current" },
    { label: "All pages", value: "all" },
    { label: "Custom range", value: "custom" },
  ];

  const select = (indices: number[]) => {
    onSelectedIndicesChange(indices);
    setCustomRange(formatPageSelection(indices));
  };

  const togglePage = (index: number) => {
    playClick();
    const next = new Set(selectedIndices);
    if (!next.delete(index)) {
      next.add(index);
    }
    select([...next].sort((a, b) => a - b));
  };

  return (
    <div className="space-y-3 rounded-lg bg-muted/40 p-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-medium text-sm">Export Scope</h3>
          <p className="text-muted-foreground text-xs">{pageCount} pages</p>
        </div>
      </div>

      <RadioGroup
        className="flex flex-row gap-2"
        onValueChange={(v) => {
          const next = v as PageScope;
          onScopeChange(next);
          if (next === "all") {
            select(pageNumbers.map((n) => n - 1));
          }
        }}
        value={scope}
      >
        {scopes.map(({ label, value }) => (
          <div
            className="flex items-center space-x-2 rounded-md border border-input bg-background/50 p-2 hover:bg-muted"
            key={value}
          >
            <RadioGroupItem id={`scope-${value}`} value={value} />
            <Label
              className="cursor-pointer font-normal text-xs"
              htmlFor={`scope-${value}`}
            >
              {label}
            </Label>
          </div>
        ))}
      </RadioGroup>

      {scope === "custom" && (
        <div className="fade-in slide-in-from-top-2 animate-in space-y-3 pt-2 duration-200">
          <div className="space-y-1.5">
            <Label className="text-xs" htmlFor="export-page-range">
              Page Range
            </Label>
            <Input
              className="h-8 bg-background"
              id="export-page-range"
              onChange={(e) => {
                setCustomRange(e.target.value);
                onSelectedIndicesChange(
                  parsePageRange(e.target.value, pageCount)
                );
              }}
              placeholder="e.g. 1-3, 5, 8"
              value={customRange}
            />
            <p className="text-[10px] text-muted-foreground">
              Enter page numbers separated by commas (e.g. "1, 3, 5") or ranges
              (e.g. "1-5")
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="font-medium text-xs">Select Pages</p>
            <div className="flex flex-wrap gap-1.5 rounded-md border border-input bg-background/30 p-2">
              {pageNumbers.map((n) => (
                <button
                  aria-pressed={selectedIndices.includes(n - 1)}
                  className={cn(
                    "flex size-6 cursor-pointer items-center justify-center rounded text-xs transition-colors",
                    selectedIndices.includes(n - 1)
                      ? "bg-primary font-medium text-primary-foreground shadow-sm"
                      : "bg-muted text-muted-foreground hover:bg-muted/80"
                  )}
                  key={n}
                  onClick={() => togglePage(n - 1)}
                  type="button"
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
