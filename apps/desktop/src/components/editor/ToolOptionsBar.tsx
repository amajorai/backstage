import { Slider } from "@repo/ui/slider";
import { Layers, Square } from "lucide-react";
import { ColorPicker, ColorPickerTrigger } from "@/components/ui/color-picker";
import { ColorPickerPanel } from "@/components/ui/color-picker/panel";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/editor-store-context";

function Divider() {
  return <div className="w-2 shrink-0" />;
}

function SliderField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="shrink-0 text-muted-foreground text-xs">{label}</span>
      <div className="w-24 min-w-10 shrink">
        <Slider
          max={max}
          min={min}
          onValueChange={([v]) => onChange(v)}
          step={step}
          value={[value]}
        />
      </div>
      <span className="w-8 shrink-0 text-right text-xs tabular-nums">
        {format ? format(value) : value}
      </span>
    </div>
  );
}

function SelectOptions() {
  const {
    selectActiveLayerOnly,
    setSelectActiveLayerOnly,
    activeLayerIds,
    layers,
  } = useEditorStore();

  const activeLayer = layers.find((l) => activeLayerIds.includes(l.id));

  return (
    <div className="flex min-w-0 items-center gap-3">
      <button
        className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded px-2 py-0.5 text-xs transition-colors ${
          selectActiveLayerOnly
            ? "bg-primary/15 text-primary"
            : "text-muted-foreground hover:bg-muted hover:text-foreground"
        }`}
        onClick={() => {
          sounds.click();
          setSelectActiveLayerOnly(!selectActiveLayerOnly);
        }}
        type="button"
      >
        <Layers className="size-3" />
        Active Layer Only
      </button>
      {activeLayer && (
        <>
          <Divider />
          <span className="flex min-w-0 items-center gap-1 text-muted-foreground text-xs">
            <Square className="size-3 shrink-0" />
            <span className="max-w-48 truncate" title={activeLayer.name}>
              {activeLayer.name}
            </span>
          </span>
        </>
      )}
    </div>
  );
}

/** Brush and eraser options: size and opacity, and the color for the brush. */
function BrushOptions({ withColor }: { withColor: boolean }) {
  const {
    brushColor,
    brushSize,
    brushOpacity,
    setBrushColor,
    setBrushSize,
    setBrushOpacity,
  } = useEditorStore();

  return (
    <div className="flex min-w-0 items-center gap-3">
      {withColor && (
        <>
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="shrink-0 text-muted-foreground text-xs">
              Color
            </span>
            <ColorPicker onValueChange={setBrushColor} value={brushColor}>
              <ColorPickerTrigger className="h-6 w-6 rounded border border-border p-0">
                <div
                  className="size-full rounded"
                  style={{ backgroundColor: brushColor }}
                />
              </ColorPickerTrigger>
              <ColorPickerPanel />
            </ColorPicker>
          </div>
          <Divider />
        </>
      )}
      <SliderField
        format={(v) => `${v}px`}
        label="Size"
        max={200}
        min={1}
        onChange={setBrushSize}
        value={brushSize}
      />
      <Divider />
      <SliderField
        format={(v) => `${v}%`}
        label="Opacity"
        max={100}
        min={1}
        onChange={(v) => setBrushOpacity(v / 100)}
        value={Math.round(brushOpacity * 100)}
      />
    </div>
  );
}

function MagicSelectOptions() {
  const { magicSelectTolerance, setMagicSelectTolerance } = useEditorStore();

  return (
    <div className="flex min-w-0 items-center gap-3">
      <SliderField
        label="Tolerance"
        max={255}
        min={0}
        onChange={setMagicSelectTolerance}
        value={magicSelectTolerance}
      />
    </div>
  );
}

const TOOL_LABELS: Record<string, string> = {
  select: "Select",
  brush: "Brush",
  eraser: "Eraser",
  crop: "Crop",
  eyedropper: "Eyedropper",
  "magic-select": "Magic Select",
  text: "Text",
  rect: "Rectangle",
  ellipse: "Ellipse",
};

export function ToolOptionsBar() {
  const { activeTool } = useEditorStore();

  const renderOptions = () => {
    switch (activeTool) {
      case "select":
        return <SelectOptions />;
      case "brush":
        return <BrushOptions withColor />;
      case "eraser":
        return <BrushOptions withColor={false} />;
      case "magic-select":
        return <MagicSelectOptions />;
      default:
        return null;
    }
  };

  const options = renderOptions();

  return (
    <div className="flex min-w-0 items-center gap-2">
      <span
        className={cn(
          "shrink-0 whitespace-nowrap font-medium text-muted-foreground text-xs",
          options && "group-data-[tight]/title-bar:sr-only"
        )}
      >
        {TOOL_LABELS[activeTool] ?? activeTool}
      </span>
      {options && (
        <>
          <div className="w-2 shrink-0 group-data-[tight]/title-bar:hidden" />
          {options}
        </>
      )}
    </div>
  );
}
