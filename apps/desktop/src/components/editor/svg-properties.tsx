import { useMemo } from "react";
import { ColorSwapGrid } from "@/components/editor/fields/color-swap-grid";
import { extractSvgColors } from "@/lib/svg-color-map";
import type { SvgLayer } from "@/stores/use-editor-store";

interface SvgPropertiesProps {
  layer: SvgLayer;
  onUpdate: (updates: Partial<SvgLayer>) => void;
}

export function SvgProperties({ layer, onUpdate }: SvgPropertiesProps) {
  const colors = useMemo(
    () => extractSvgColors(layer.svgString),
    [layer.svgString]
  );

  if (colors.length === 0) {
    return (
      <div className="text-muted-foreground text-xs">
        No editable colors detected
      </div>
    );
  }

  return (
    <ColorSwapGrid
      colorMap={layer.colorMap}
      colors={colors}
      onColorChange={(original, color) =>
        onUpdate({ colorMap: { ...layer.colorMap, [original]: color } })
      }
      title="SVG Colors"
    />
  );
}
