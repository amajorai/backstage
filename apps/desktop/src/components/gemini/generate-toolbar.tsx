// The model, how many pictures, the expected cost and the Generate button.
import { Button } from "@repo/ui/button";
import { Checkbox } from "@repo/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { Loader2 } from "lucide-react";
import { click as playClick } from "@/lib/sounds";

const GENERATION_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

interface GenerateToolbarProps {
  canGenerate: boolean;
  count: number;
  estimatedCost: number | null;
  isGenerating: boolean;
  model: string;
  modelChoices: { label: string; value: string }[];
  onCountChange: (count: number) => void;
  onGenerate: () => void;
  onModelChange: (model: string) => void;
  onReuseSelectedChange: (reuse: boolean) => void;
  progress: { current: number; total: number };
  /** Whether the selected pictures are the input of the next generation. */
  reuseSelected: boolean;
  selectedCount: number;
}

export function GenerateToolbar({
  canGenerate,
  count,
  estimatedCost,
  isGenerating,
  model,
  modelChoices,
  onCountChange,
  onGenerate,
  onModelChange,
  onReuseSelectedChange,
  progress,
  reuseSelected,
  selectedCount,
}: GenerateToolbarProps) {
  return (
    <>
      <Select onValueChange={(v) => onModelChange(v ?? "")} value={model}>
        <SelectTrigger className="!h-8 !bg-transparent min-w-0 max-w-48 flex-1 border-0 px-2">
          <SelectValue>
            {modelChoices.find((m) => m.value === model)?.label ?? model}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {modelChoices.map((m) => (
            <SelectItem key={m.value} value={m.value}>
              {m.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        disabled={isGenerating}
        onValueChange={(v) => onCountChange(Number(v))}
        value={String(count)}
      >
        <SelectTrigger className="!h-8 !bg-transparent w-16 shrink-0 border-0 px-2">
          <SelectValue>{count}×</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {GENERATION_COUNTS.map((choice) => (
            <SelectItem key={choice} value={String(choice)}>
              {choice}×
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {estimatedCost !== null && (
        <span className="shrink-0 text-[10px] text-muted-foreground">
          ~${estimatedCost.toFixed(3)}
        </span>
      )}
      <div className="flex-1" />
      {selectedCount > 0 && (
        <label
          className="flex cursor-pointer items-center gap-1.5 text-muted-foreground text-xs hover:text-foreground"
          htmlFor="reuse-selected-images"
        >
          <Checkbox
            checked={reuseSelected}
            id="reuse-selected-images"
            onCheckedChange={(checked) =>
              onReuseSelectedChange(checked === true)
            }
          />
          <span>Use {selectedCount} selected as input</span>
        </label>
      )}
      <Button
        disabled={!canGenerate || isGenerating}
        onClick={() => {
          playClick();
          onGenerate();
        }}
        size="default"
      >
        {isGenerating ? (
          <>
            <Loader2 className="mr-2 size-4 animate-spin" />
            {progress.total > 1
              ? `${progress.current}/${progress.total}`
              : "Generating..."}
          </>
        ) : (
          "Generate"
        )}
      </Button>
    </>
  );
}
