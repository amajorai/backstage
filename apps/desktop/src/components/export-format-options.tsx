// The choices of the export dialog that shape the file: format, resolution and
// the quality or frame rate slider.
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/select";
import { Slider } from "@repo/ui/slider";
import { Fragment, useMemo } from "react";
import { ExportChoiceButton } from "@/components/export-choice-button";
import {
  ANIMATED_FORMATS,
  DOCUMENT_FORMATS,
  type ExportFormat,
  getResolutionPresets,
  IMAGE_FORMATS,
  isAnimatedFormat,
  linkSize,
  type Size,
  type SizeInput,
} from "@/lib/export-options";

export function ExportFormatOptions({
  canExportDocuments,
  format,
  hasAnimatedLayers,
  onFormatChange,
}: {
  canExportDocuments: boolean;
  format: ExportFormat;
  hasAnimatedLayers: boolean;
  onFormatChange: (format: ExportFormat) => void;
}) {
  const groups = [
    IMAGE_FORMATS,
    canExportDocuments ? DOCUMENT_FORMATS : [],
    hasAnimatedLayers ? ANIMATED_FORMATS : [],
  ].filter((group) => group.length > 0);
  return (
    <div>
      <p className="mb-2 block font-medium text-sm">Format</p>
      <div className="flex flex-wrap items-center gap-2">
        {groups.map((group, i) => (
          <Fragment key={group[0].value}>
            {i > 0 && <span aria-hidden className="w-2" />}
            {group.map((f) => (
              <ExportChoiceButton
                key={f.value}
                onSelect={() => onFormatChange(f.value)}
                selected={format === f.value}
              >
                {f.label}
              </ExportChoiceButton>
            ))}
          </Fragment>
        ))}
      </div>
      {hasAnimatedLayers && isAnimatedFormat(format) && (
        <p className="mt-2 text-muted-foreground text-xs">
          Animated export will capture all frames from animated layers
        </p>
      )}
    </div>
  );
}

function SizeField({
  id,
  label,
  onChange,
  value,
}: {
  id: string;
  label: string;
  onChange: (value: number | null) => void;
  value: number | null;
}) {
  return (
    <div className="flex-1">
      <label className="mb-1 block text-muted-foreground text-xs" htmlFor={id}>
        {label}
      </label>
      <input
        className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
        id={id}
        min={1}
        onChange={(e) =>
          onChange(e.target.value === "" ? null : Number(e.target.value))
        }
        type="number"
        value={value ?? ""}
      />
    </div>
  );
}

export function ExportResolutionOptions({
  customSize,
  isBatchMode,
  onCustomSizeChange,
  onResolutionChange,
  originalSize,
  resolution,
}: {
  customSize: SizeInput;
  /** Several images: the size is a box, else it keeps the design's shape. */
  isBatchMode: boolean;
  onCustomSizeChange: (size: SizeInput) => void;
  onResolutionChange: (resolution: string) => void;
  originalSize: Size;
  resolution: string;
}) {
  const presets = useMemo(
    () =>
      getResolutionPresets(
        originalSize.width,
        originalSize.height,
        isBatchMode
      ),
    [originalSize.width, originalSize.height, isBatchMode]
  );
  const changeSide = (side: keyof Size, value: number | null) =>
    onCustomSizeChange(
      isBatchMode
        ? { ...customSize, [side]: value }
        : linkSize(originalSize, side, value)
    );
  return (
    <>
      <div>
        <p className="mb-2 block font-medium text-sm">Resolution</p>
        <Select
          onValueChange={(v) => v && onResolutionChange(v)}
          value={resolution}
        >
          <SelectTrigger className="w-full">
            <SelectValue>
              {presets.find((r) => r.value === resolution)?.label}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {presets.map((r) => (
              <SelectItem key={r.value} value={r.value}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {resolution === "custom" && (
        <div className="flex gap-3">
          <SizeField
            id="export-width"
            label="Width"
            onChange={(value) => changeSide("width", value)}
            value={customSize.width}
          />
          <SizeField
            id="export-height"
            label="Height"
            onChange={(value) => changeSide("height", value)}
            value={customSize.height}
          />
        </div>
      )}
      {isBatchMode && resolution !== "original" && (
        <p className="text-muted-foreground text-xs">
          Each image keeps its shape and is made to fit inside this size.
        </p>
      )}
    </>
  );
}

export function ExportSlider({
  label,
  max,
  min,
  onChange,
  step,
  unit,
  value,
}: {
  label: string;
  max: number;
  min: number;
  onChange: (value: number) => void;
  step: number;
  unit: string;
  value: number;
}) {
  return (
    <div>
      <div className="mb-2 flex justify-between font-medium text-sm">
        <span>{label}</span>
        <span className="text-muted-foreground">
          {value}
          {unit}
        </span>
      </div>
      <Slider
        max={max}
        min={min}
        onValueChange={(values) => onChange(values[0])}
        step={step}
        value={[value]}
      />
    </div>
  );
}
