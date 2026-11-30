import { FlipHorizontal2, FlipVertical2 } from "lucide-react";
import { AdjustmentProperties } from "@/components/editor/adjustment-properties";
import { ColorField } from "@/components/editor/fields/color-field";
import { CornerRadiusField } from "@/components/editor/fields/corner-radius-field";
import { SliderInputRow } from "@/components/editor/fields/field-rows";
import {
  PillToggle,
  ToggleButton,
} from "@/components/editor/fields/toggle-buttons";
import { computeAutoAdjustments } from "@/lib/auto-adjust";
import {
  DEFAULT_ADJUSTMENTS,
  type ImageLayer,
  type Layer,
} from "@/stores/use-editor-store";

interface ImagePropertiesProps {
  layer: ImageLayer;
  onUpdate: (updates: Partial<Layer>) => void;
  /** Several images selected: changes go to all, per-image tools are hidden. */
  multi?: boolean;
}

function SectionDivider({ label }: { label: string }) {
  return (
    <div className="border-border border-t pt-3">
      <span className="mb-2 block font-medium text-muted-foreground text-xs uppercase">
        {label}
      </span>
    </div>
  );
}

const FILL_MODES = ["stretch", "fit", "fill"] as const;

const SHADOW_SLIDERS = [
  { label: "Blur", key: "shadowBlur", min: 0, max: 50 },
  { label: "X", key: "shadowOffsetX", min: -100, max: 100 },
  { label: "Y", key: "shadowOffsetY", min: -100, max: 100 },
] as const;

/** Color trigger with a clear swatch for fully transparent colors. */
function EffectColorField({
  value,
  onChange,
}: {
  value: string;
  onChange: (color: string) => void;
}) {
  return (
    <ColorField
      onChange={onChange}
      swatchClassName="shrink-0"
      swatchMode="clear-rgba"
      textClassName="text-xs"
      value={value}
    />
  );
}

export function ImageProperties({
  layer,
  onUpdate,
  multi = false,
}: ImagePropertiesProps) {
  const fillMode = layer.fillMode ?? "stretch";

  return (
    <div className="space-y-3">
      {/* Position, size and rotation live in the Position panel (P1) */}
      <SectionDivider label="Flip" />
      <div className="space-y-2">
        <div className="flex gap-2">
          <ToggleButton
            active={Boolean(layer.flipHorizontal)}
            className="h-8 flex-1 gap-1 text-xs"
            offVariant="outline"
            onClick={() => onUpdate({ flipHorizontal: !layer.flipHorizontal })}
          >
            <FlipHorizontal2 className="size-3" />
            Flip H
          </ToggleButton>
          <ToggleButton
            active={Boolean(layer.flipVertical)}
            className="h-8 flex-1 gap-1 text-xs"
            offVariant="outline"
            onClick={() => onUpdate({ flipVertical: !layer.flipVertical })}
          >
            <FlipVertical2 className="size-3" />
            Flip V
          </ToggleButton>
        </div>
      </div>

      <SectionDivider label="Corner Radius" />
      <CornerRadiusField
        cornerRadius={layer.cornerRadius}
        onChange={(cornerRadius) => onUpdate({ cornerRadius })}
      />

      <SectionDivider label="Fill Mode" />
      <div className="flex gap-1">
        {FILL_MODES.map((mode) => (
          <PillToggle
            active={fillMode === mode}
            key={mode}
            onClick={() => onUpdate({ fillMode: mode })}
          >
            {mode.charAt(0).toUpperCase() + mode.slice(1)}
          </PillToggle>
        ))}
      </div>

      <SectionDivider label="Shadow" />
      <div className="space-y-2">
        <EffectColorField
          onChange={(shadowColor) => onUpdate({ shadowColor })}
          value={layer.shadowColor ?? "rgba(0,0,0,0.5)"}
        />
        {SHADOW_SLIDERS.map(({ label, key, min, max }) => (
          <SliderInputRow
            key={key}
            label={label}
            max={max}
            min={min}
            onChange={(value) => onUpdate({ [key]: value })}
            value={layer[key] ?? 0}
          />
        ))}
      </div>

      <SectionDivider label="Glow" />
      <div className="space-y-2">
        <EffectColorField
          onChange={(glowColor) => onUpdate({ glowColor })}
          value={layer.glowColor ?? "#ffffff00"}
        />
        <SliderInputRow
          label="Size"
          max={30}
          min={0}
          onChange={(glowSize) => onUpdate({ glowSize })}
          value={layer.glowSize ?? 0}
        />
      </div>

      {/* Adjustments */}
      <div className="border-border border-t pt-3">
        <AdjustmentProperties
          adjustments={layer.adjustments ?? { ...DEFAULT_ADJUSTMENTS }}
          onAutoAdjust={
            multi ? undefined : () => computeAutoAdjustments(layer.dataUrl)
          }
          onUpdate={(adjustments) => onUpdate({ adjustments })}
        />
      </div>
    </div>
  );
}
