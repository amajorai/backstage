// The look of the selected title: font, size, weight, colours, alignment,
// outline, the box behind it, the style of its second line, the accent bar
// and the full-frame tint. Every change is one undo step; a slider or
// colour drag is one too.

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { AlignCenter, AlignLeft, AlignRight } from "lucide-react";
import type { ReactNode } from "react";
import { ColorField } from "@/studio/components/ColorField";
import { SegmentedField } from "@/studio/components/SegmentedField";
import { SliderField } from "@/studio/components/SliderField";
import { SwitchField } from "@/studio/components/SwitchField";
import { formatPercent } from "@/studio/lib/format";
import { titleFontStack, titleWeightRange } from "@/studio/lib/title-fonts";
import { TITLE_LIMITS } from "@/studio/presets/title-style";
import {
  TEXT_FONT_FAMILIES,
  type TextAlign,
  type TextStyle,
} from "@/studio/types";

export type TextStylePatch = (patch: Partial<TextStyle>, label: string) => void;

interface TitleStyleFieldsProps {
  style: TextStyle;
  onChange: TextStylePatch;
}

const ALIGN_OPTIONS = [
  { value: "left", label: "Left", icon: <AlignLeft /> },
  { value: "center", label: "Centre", icon: <AlignCenter /> },
  { value: "right", label: "Right", icon: <AlignRight /> },
] as const satisfies readonly {
  value: TextAlign;
  label: string;
  icon: ReactNode;
}[];

const DEFAULT_BACKGROUND = {
  color: "#000000",
  opacity: 0.7,
  padding: 0.4,
  radius: 0.15,
};
const DEFAULT_SUBLINE = { scale: 0.6, color: "#e2e8f0", fontWeight: 500 };
const DEFAULT_ACCENT = "#e11d48";
const DEFAULT_BACKDROP = { color: "#000000", opacity: 0.6 };

/** Font size as a share of the frame's shorter side. */
const formatSize = (value: number) => `${(value * 100).toFixed(1)}%`;
const formatWeight = (value: number) => `${Math.round(value)}`;
const formatTimes = (value: number) => `${value.toFixed(2)}x`;

export const FieldGroup = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <div className="flex flex-col gap-3 pt-1">
    <p className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
      {title}
    </p>
    {children}
  </div>
);

const WeightField = ({
  family,
  value,
  label,
  onChange,
}: {
  family: string;
  value: number;
  label: string;
  onChange: (fontWeight: number) => void;
}) => {
  const range = titleWeightRange(family);
  if (range.min === range.max) {
    return null;
  }
  return (
    <SliderField
      format={formatWeight}
      historyLabel={label}
      label={label}
      max={range.max}
      min={range.min}
      onChange={onChange}
      step={100}
      value={Math.min(range.max, Math.max(range.min, value))}
    />
  );
};

/** Font, size, weight, colour, alignment, spacing and outline. */
export const TitleTextFields = ({ style, onChange }: TitleStyleFieldsProps) => {
  const known: readonly string[] = TEXT_FONT_FAMILIES;
  const families = known.includes(style.fontFamily)
    ? known
    : [style.fontFamily, ...known];
  return (
    <FieldGroup title="Text">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-muted-foreground text-xs">Font</span>
        <Select
          onValueChange={(value) => {
            if (typeof value === "string" && value) {
              onChange({ fontFamily: value }, "Title font");
            }
          }}
          value={style.fontFamily}
        >
          <SelectTrigger aria-label="Font" className="h-8 w-full text-xs">
            <SelectValue>{style.fontFamily}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {families.map((family) => (
              <SelectItem key={family} value={family}>
                <span style={{ fontFamily: titleFontStack(family) }}>
                  {family}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <SliderField
        format={formatSize}
        historyLabel="Title size"
        label="Size"
        max={TITLE_LIMITS.fontSize.max}
        min={TITLE_LIMITS.fontSize.min}
        onChange={(fontSize) => onChange({ fontSize }, "Title size")}
        step={0.002}
        value={style.fontSize}
      />
      <WeightField
        family={style.fontFamily}
        label="Weight"
        onChange={(fontWeight) => onChange({ fontWeight }, "Title weight")}
        value={style.fontWeight}
      />
      <SwitchField
        checked={style.italic}
        label="Italic"
        onChange={(italic) => onChange({ italic }, "Title italic")}
      />
      <SegmentedField
        iconOnly
        label="Alignment"
        onChange={(align) => onChange({ align }, "Title alignment")}
        options={ALIGN_OPTIONS}
        value={style.align}
      />
      <fieldset className="flex gap-2">
        <ColorField
          historyLabel="Title colour"
          label="Colour"
          onChange={(color) => onChange({ color }, "Title colour")}
          value={style.color}
        />
        <ColorField
          historyLabel="Outline colour"
          label="Outline"
          onChange={(strokeColor) =>
            onChange({ strokeColor }, "Outline colour")
          }
          value={style.strokeColor}
        />
      </fieldset>
      <SliderField
        format={(value) => formatPercent(value / TITLE_LIMITS.strokeWidth.max)}
        historyLabel="Outline width"
        label="Outline width"
        max={TITLE_LIMITS.strokeWidth.max}
        min={TITLE_LIMITS.strokeWidth.min}
        onChange={(strokeWidth) => onChange({ strokeWidth }, "Outline width")}
        step={0.005}
        value={style.strokeWidth}
      />
      <SwitchField
        checked={style.shadow}
        label="Shadow"
        onChange={(shadow) => onChange({ shadow }, "Title shadow")}
      />
      <SliderField
        format={formatTimes}
        historyLabel="Line spacing"
        label="Line spacing"
        max={TITLE_LIMITS.lineHeight.max}
        min={TITLE_LIMITS.lineHeight.min}
        onChange={(lineHeight) => onChange({ lineHeight }, "Line spacing")}
        step={0.05}
        value={style.lineHeight}
      />
      <SliderField
        format={(value) => `${Math.round(value * 100)}%`}
        historyLabel="Letter spacing"
        label="Letter spacing"
        max={TITLE_LIMITS.letterSpacing.max}
        min={TITLE_LIMITS.letterSpacing.min}
        onChange={(letterSpacing) =>
          onChange({ letterSpacing }, "Letter spacing")
        }
        step={0.01}
        value={style.letterSpacing}
      />
    </FieldGroup>
  );
};

/** The box behind the text, the second line, the accent bar and the tint. */
export const TitleDecorFields = ({
  style,
  onChange,
}: TitleStyleFieldsProps) => {
  const { background, subline } = style;
  const accentColor = style.accentColor ?? null;
  const backdrop = style.backdrop ?? null;
  return (
    <FieldGroup title="Background and lines">
      <SwitchField
        checked={background !== null}
        label="Box behind the text"
        onChange={(on) =>
          onChange(
            { background: on ? DEFAULT_BACKGROUND : null },
            on ? "Add title box" : "Remove title box"
          )
        }
      />
      {background ? (
        <>
          <fieldset className="flex">
            <ColorField
              historyLabel="Box colour"
              label="Box colour"
              onChange={(color) =>
                onChange({ background: { ...background, color } }, "Box colour")
              }
              value={background.color}
            />
          </fieldset>
          <SliderField
            format={formatPercent}
            historyLabel="Box opacity"
            label="Box opacity"
            max={TITLE_LIMITS.opacity.max}
            min={TITLE_LIMITS.opacity.min}
            onChange={(opacity) =>
              onChange(
                { background: { ...background, opacity } },
                "Box opacity"
              )
            }
            step={0.05}
            value={background.opacity}
          />
          <SliderField
            format={formatTimes}
            historyLabel="Box padding"
            label="Box padding"
            max={TITLE_LIMITS.padding.max}
            min={TITLE_LIMITS.padding.min}
            onChange={(padding) =>
              onChange(
                { background: { ...background, padding } },
                "Box padding"
              )
            }
            step={0.05}
            value={background.padding}
          />
          <SliderField
            format={formatTimes}
            historyLabel="Box corners"
            label="Corner radius"
            max={TITLE_LIMITS.radius.max}
            min={TITLE_LIMITS.radius.min}
            onChange={(radius) =>
              onChange({ background: { ...background, radius } }, "Box corners")
            }
            step={0.05}
            value={background.radius}
          />
        </>
      ) : null}
      <SwitchField
        checked={Boolean(subline)}
        description="A smaller line under the first, like a role under a name."
        label="Second line style"
        onChange={(on) =>
          onChange(
            { subline: on ? DEFAULT_SUBLINE : null },
            on ? "Style second line" : "Plain second line"
          )
        }
      />
      {subline ? (
        <>
          <SliderField
            format={formatPercent}
            historyLabel="Second line size"
            label="Second line size"
            max={TITLE_LIMITS.sublineScale.max}
            min={TITLE_LIMITS.sublineScale.min}
            onChange={(scale) =>
              onChange({ subline: { ...subline, scale } }, "Second line size")
            }
            step={0.02}
            value={subline.scale}
          />
          <WeightField
            family={style.fontFamily}
            label="Second line weight"
            onChange={(fontWeight) =>
              onChange(
                { subline: { ...subline, fontWeight } },
                "Second line weight"
              )
            }
            value={subline.fontWeight}
          />
          <fieldset className="flex">
            <ColorField
              historyLabel="Second line colour"
              label="Second line colour"
              onChange={(color) =>
                onChange(
                  { subline: { ...subline, color } },
                  "Second line colour"
                )
              }
              value={subline.color}
            />
          </fieldset>
        </>
      ) : null}
      <SwitchField
        checked={accentColor !== null}
        label="Accent bar"
        onChange={(on) =>
          onChange(
            { accentColor: on ? DEFAULT_ACCENT : null },
            on ? "Add accent bar" : "Remove accent bar"
          )
        }
      />
      {accentColor ? (
        <fieldset className="flex">
          <ColorField
            historyLabel="Accent colour"
            label="Accent colour"
            onChange={(color) =>
              onChange({ accentColor: color }, "Accent colour")
            }
            value={accentColor}
          />
        </fieldset>
      ) : null}
      <SwitchField
        checked={backdrop !== null}
        description="Tints the whole frame while the title shows."
        label="Frame tint"
        onChange={(on) =>
          onChange(
            { backdrop: on ? DEFAULT_BACKDROP : null },
            on ? "Add frame tint" : "Remove frame tint"
          )
        }
      />
      {backdrop ? (
        <>
          <fieldset className="flex">
            <ColorField
              historyLabel="Tint colour"
              label="Tint colour"
              onChange={(color) =>
                onChange({ backdrop: { ...backdrop, color } }, "Tint colour")
              }
              value={backdrop.color}
            />
          </fieldset>
          <SliderField
            format={formatPercent}
            historyLabel="Tint opacity"
            label="Tint opacity"
            max={TITLE_LIMITS.opacity.max}
            min={TITLE_LIMITS.opacity.min}
            onChange={(opacity) =>
              onChange({ backdrop: { ...backdrop, opacity } }, "Tint opacity")
            }
            step={0.05}
            value={backdrop.opacity}
          />
        </>
      ) : null}
    </FieldGroup>
  );
};
