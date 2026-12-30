// What of the open image is sent along.
import { Checkbox } from "@repo/ui/checkbox";
import { Label } from "@repo/ui/label";
import { RadioGroup, RadioGroupItem } from "@repo/ui/radio-group";
import type { EditorInput, EditorInputMode } from "@/hooks/use-editor-input";

const MODES: { label: string; value: EditorInputMode }[] = [
  { label: "None (generate from scratch)", value: "none" },
  { label: "Canvas composite", value: "composite" },
  { label: "Individual layers", value: "layers" },
];

export function EditorInputSection({ input }: { input: EditorInput }) {
  const { layers, mode, selectedIds, setMode, toggleLayer } = input;
  return (
    <div className="flex flex-col gap-2">
      <Label className="text-xs">Input Images</Label>
      <RadioGroup
        className="flex flex-col gap-1"
        onValueChange={(v) => setMode(v as EditorInputMode)}
        value={mode}
      >
        {MODES.map(({ label, value }) => (
          <label
            className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-xs hover:bg-muted/50"
            htmlFor={`editor-input-${value}`}
            key={value}
          >
            <RadioGroupItem id={`editor-input-${value}`} value={value} />
            <span>{label}</span>
          </label>
        ))}
      </RadioGroup>

      {mode === "layers" && layers.length > 0 && (
        <div className="mt-1 flex flex-col gap-1 rounded-md border border-border bg-muted/20 p-2">
          <p className="mb-1 text-[10px] text-muted-foreground">
            Each selected layer becomes a separate image input.
          </p>
          {layers.map((layer) => (
            <label
              className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs hover:bg-muted/50"
              htmlFor={`input-layer-${layer.id}`}
              key={layer.id}
            >
              <Checkbox
                checked={selectedIds.has(layer.id)}
                id={`input-layer-${layer.id}`}
                onCheckedChange={(checked) =>
                  toggleLayer(layer.id, checked === true)
                }
              />
              <span className="truncate">{layer.name || "Layer"}</span>
              <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                {layer.type}
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
