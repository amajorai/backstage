import { Label } from "@repo/ui/label";
import { RadioGroup, RadioGroupItem } from "@repo/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { CheckSquare2, Layers, Square } from "lucide-react";
import { type LayerScope, layerChoices } from "@/lib/export-options";
import type { Layer } from "@/stores/use-editor-store";

interface ExportLayerScopeOptionsProps {
  /** Layers of the one page the Layer Export applies to. */
  layers: readonly Layer[];
  scope: LayerScope;
  onScopeChange: (scope: LayerScope) => void;
  /** Place in `layers` of the layer exported in "single" scope. */
  selectedIndex: number;
  onSelectedIndexChange: (index: number) => void;
  /** Places in `layers` of the layers exported in "select" scope. */
  selectedIndices: Set<number>;
  onSelectedIndicesChange: (indices: Set<number>) => void;
}

const layerLabel = (layer: Layer | undefined, index: number): string =>
  layer?.name || `Layer ${index + 1}`;

/**
 * The Layer Export card of the Export dialog: all layers, one layer, or a
 * picked set. Hidden when the page shows one layer or none.
 */
export function ExportLayerScopeOptions({
  layers,
  scope,
  onScopeChange,
  selectedIndex,
  onSelectedIndexChange,
  selectedIndices,
  onSelectedIndicesChange,
}: ExportLayerScopeOptionsProps) {
  const singleChoices = layerChoices(layers, "single");
  const pickChoices = layerChoices(layers, "select");
  if (singleChoices.length <= 1) {
    return null;
  }
  return (
    <div className="space-y-3 rounded-lg bg-muted/40 p-4">
      <h3 className="font-medium text-sm">Layer Export</h3>
      <RadioGroup
        className="flex flex-row gap-2"
        onValueChange={(v) => {
          const next = v as LayerScope;
          onScopeChange(next);
          if (next === "select") {
            onSelectedIndicesChange(new Set(pickChoices));
          }
          // The first place can be a hidden layer, or one of another page
          if (next === "single" && !singleChoices.includes(selectedIndex)) {
            onSelectedIndexChange(singleChoices[0]);
          }
        }}
        value={scope}
      >
        <div className="flex items-center space-x-2 rounded-md border border-input bg-background/50 p-2 hover:bg-muted">
          <RadioGroupItem id="layer-composite" value="composite" />
          <Label
            className="flex cursor-pointer items-center gap-1.5 font-normal text-xs"
            htmlFor="layer-composite"
          >
            <Layers className="size-3 shrink-0" />
            All layers
          </Label>
        </div>
        <div className="flex items-center space-x-2 rounded-md border border-input bg-background/50 p-2 hover:bg-muted">
          <RadioGroupItem id="layer-single" value="single" />
          <Label
            className="flex cursor-pointer items-center gap-1.5 font-normal text-xs"
            htmlFor="layer-single"
          >
            <Square className="size-3 shrink-0" />
            Single
          </Label>
        </div>
        <div className="flex items-center space-x-2 rounded-md border border-input bg-background/50 p-2 hover:bg-muted">
          <RadioGroupItem id="layer-select" value="select" />
          <Label
            className="flex cursor-pointer items-center gap-1.5 font-normal text-xs"
            htmlFor="layer-select"
          >
            <CheckSquare2 className="size-3 shrink-0" />
            Pick layers
          </Label>
        </div>
      </RadioGroup>
      {scope === "single" && (
        <Select
          onValueChange={(v) => onSelectedIndexChange(Number(v))}
          value={String(selectedIndex)}
        >
          <SelectTrigger className="w-full">
            <SelectValue>
              {layerLabel(layers[selectedIndex], selectedIndex)}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {singleChoices.map((i) => (
              <SelectItem key={layers[i].id ?? i} value={String(i)}>
                {layerLabel(layers[i], i)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {scope === "select" && (
        <div className="space-y-1 rounded-md border border-border bg-background/30 p-2">
          {pickChoices.map((i) => (
            <label
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-muted"
              key={layers[i].id ?? i}
            >
              <input
                checked={selectedIndices.has(i)}
                className="accent-primary"
                onChange={(e) => {
                  const next = new Set(selectedIndices);
                  if (e.target.checked) {
                    next.add(i);
                  } else {
                    next.delete(i);
                  }
                  onSelectedIndicesChange(next);
                }}
                type="checkbox"
              />
              <span className="text-xs">{layerLabel(layers[i], i)}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
