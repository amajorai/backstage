import { Input } from "@repo/ui/input";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Strikethrough,
  Underline,
} from "lucide-react";
import { ColorField } from "@/components/editor/fields/color-field";
import {
  Field,
  FieldHeader,
  SliderRow,
} from "@/components/editor/fields/field-rows";
import { ToggleButton } from "@/components/editor/fields/toggle-buttons";
import { FontFamilyField } from "@/components/editor/text-properties/font-family-field";
import {
  hasTextStyle,
  toggleTextStyle,
} from "@/components/editor/text-properties/font-style";
import * as sounds from "@/lib/sounds";
import type { Layer, TextLayer } from "@/stores/use-editor-store";

interface TextPropertiesProps {
  layer: TextLayer;
  fontFamilies: string[];
  onUpdate: (updates: Partial<Layer>) => void;
  onRefreshFonts: () => void;
  /** Several text layers selected: per-layer content is not shown. */
  multi?: boolean;
}

const STYLE_TOGGLES = [
  { flag: "bold", Icon: Bold },
  { flag: "italic", Icon: Italic },
  { flag: "underline", Icon: Underline },
  { flag: "line-through", Icon: Strikethrough },
] as const;

const ALIGNS = [
  { value: "left", Icon: AlignLeft },
  { value: "center", Icon: AlignCenter },
  { value: "right", Icon: AlignRight },
] as const;

const CASES = [
  { value: "none", label: "Aa" },
  { value: "uppercase", label: "AA" },
  { value: "lowercase", label: "aa" },
  { value: "capitalize", label: "A_" },
] as const;

export function TextProperties({
  layer,
  fontFamilies,
  onUpdate,
  onRefreshFonts,
  multi = false,
}: TextPropertiesProps) {
  const currentTransform = layer.textTransform ?? "none";
  const currentAlign = layer.align ?? "left";

  return (
    <>
      {/* Text content (one layer only: each text keeps its own words) */}
      {!multi && (
        <Field label="Text">
          <Input
            className="h-8"
            onChange={(e) => onUpdate({ text: e.target.value })}
            value={layer.text}
          />
        </Field>
      )}

      <FontFamilyField
        fontFamilies={fontFamilies}
        onChange={(fontFamily) => onUpdate({ fontFamily })}
        onRefreshFonts={onRefreshFonts}
        value={layer.fontFamily}
      />

      {/* Size + style toggles */}
      <div className="flex gap-2">
        <Field className="flex-1" label="Size">
          <Input
            className="h-8"
            onChange={(e) => onUpdate({ fontSize: Number(e.target.value) })}
            type="number"
            value={layer.fontSize}
          />
        </Field>
        <div className="flex gap-1 pt-5">
          {STYLE_TOGGLES.map(({ flag, Icon }) => (
            <ToggleButton
              active={hasTextStyle(layer, flag)}
              className="h-8 w-8 p-0"
              key={flag}
              onClick={() => onUpdate(toggleTextStyle(layer, flag))}
            >
              <Icon className="size-4" />
            </ToggleButton>
          ))}
        </div>
      </div>

      {/* Alignment + Case */}
      <div className="flex gap-2">
        <Field className="flex-1" label="Align">
          <div className="flex gap-1">
            {ALIGNS.map(({ value, Icon }) => (
              <ToggleButton
                active={currentAlign === value}
                className="h-8 flex-1 p-0"
                key={value}
                onClick={() => onUpdate({ align: value })}
              >
                <Icon className="size-3.5" />
              </ToggleButton>
            ))}
          </div>
        </Field>
        <Field className="flex-1" label="Case">
          <div className="flex gap-1">
            {CASES.map(({ value, label }) => (
              <ToggleButton
                active={currentTransform === value}
                className="h-8 flex-1 p-0 text-xs"
                key={value}
                onClick={() => onUpdate({ textTransform: value })}
              >
                {label}
              </ToggleButton>
            ))}
          </div>
        </Field>
      </div>

      {/* Color + Stroke */}
      <div className="flex gap-2">
        <Field className="flex-1" label="Color">
          <ColorField
            onChange={(fill) => onUpdate({ fill })}
            value={layer.fill}
          />
        </Field>
        <Field className="flex-1" label="Border">
          <ColorField
            emptyValue="#00000000"
            onChange={(stroke) => onUpdate({ stroke })}
            value={layer.stroke}
          />
        </Field>
      </div>

      <SliderRow
        label="Border Width"
        max={20}
        min={0}
        onChange={(strokeWidth) => onUpdate({ strokeWidth })}
        value={layer.strokeWidth || 0}
        valueText={`${layer.strokeWidth ?? ""}px`}
      />
      <SliderRow
        label="Letter Spacing"
        max={200}
        min={-50}
        onChange={(letterSpacing) => onUpdate({ letterSpacing })}
        step={0.5}
        value={layer.letterSpacing ?? 0}
        valueText={`${layer.letterSpacing ?? 0}px`}
      />
      <SliderRow
        label="Line Spacing"
        max={10}
        min={0}
        onChange={(lineHeight) => onUpdate({ lineHeight })}
        step={0.05}
        value={layer.lineHeight ?? 1}
        valueText={`${layer.lineHeight ?? 1}×`}
      />

      {/* Background */}
      <div>
        <FieldHeader label="Background">
          <button
            className="text-muted-foreground text-xs hover:text-foreground"
            onClick={() => {
              sounds.click();
              onUpdate({
                backgroundColor: layer.backgroundColor ? "" : "#ffffff",
              });
            }}
            type="button"
          >
            {layer.backgroundColor ? "Remove" : "+ Add"}
          </button>
        </FieldHeader>
        {layer.backgroundColor && (
          <>
            <div className="flex gap-2">
              <div className="flex-1">
                <ColorField
                  onChange={(backgroundColor) => onUpdate({ backgroundColor })}
                  value={layer.backgroundColor}
                />
              </div>
              <SliderRow
                className="flex-1"
                headerClassName="mb-1"
                label="Padding"
                max={40}
                min={0}
                onChange={(backgroundPadding) =>
                  onUpdate({ backgroundPadding })
                }
                value={layer.backgroundPadding ?? 4}
                valueText={`${layer.backgroundPadding ?? 4}px`}
              />
            </div>
            <SliderRow
              className="mt-2"
              headerClassName="mb-1"
              label="Corner Radius"
              max={40}
              min={0}
              onChange={(backgroundCornerRadius) =>
                onUpdate({ backgroundCornerRadius })
              }
              value={layer.backgroundCornerRadius ?? 0}
              valueText={`${layer.backgroundCornerRadius ?? 0}px`}
            />
          </>
        )}
      </div>
    </>
  );
}
