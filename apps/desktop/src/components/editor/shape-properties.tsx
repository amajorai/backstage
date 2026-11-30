import { ColorField } from "@/components/editor/fields/color-field";
import { CornerRadiusField } from "@/components/editor/fields/corner-radius-field";
import { Field, SliderRow } from "@/components/editor/fields/field-rows";
import type { Layer, ShapeLayer } from "@/stores/use-editor-store";

interface ShapePropertiesProps {
  layer: ShapeLayer;
  onUpdate: (updates: Partial<Layer>) => void;
}

export function ShapeProperties({ layer, onUpdate }: ShapePropertiesProps) {
  const innerRadius = Math.round((layer.innerRadiusRatio ?? 0.5) * 100);
  return (
    <>
      <div className="flex gap-2">
        <Field className="flex-1" label="Fill">
          <ColorField
            onChange={(fill) => onUpdate({ fill })}
            value={layer.fill}
          />
        </Field>
        <Field className="flex-1" label="Stroke">
          <ColorField
            emptyValue="#00000000"
            onChange={(stroke) => onUpdate({ stroke })}
            value={layer.stroke}
          />
        </Field>
      </div>
      <SliderRow
        label="Stroke Width"
        max={20}
        min={0}
        onChange={(strokeWidth) => onUpdate({ strokeWidth })}
        value={layer.strokeWidth}
        valueText={`${layer.strokeWidth}px`}
      />
      {layer.shapeType === "polygon" && (
        <SliderRow
          label="Sides"
          max={12}
          min={3}
          onChange={(sides) => onUpdate({ sides })}
          value={layer.sides ?? 6}
          valueText={layer.sides ?? 6}
        />
      )}
      {layer.shapeType === "star" && (
        <>
          <SliderRow
            label="Points"
            max={12}
            min={3}
            onChange={(starPoints) => onUpdate({ starPoints })}
            value={layer.starPoints ?? 5}
            valueText={layer.starPoints ?? 5}
          />
          <SliderRow
            label="Inner Radius"
            max={90}
            min={10}
            onChange={(percent) =>
              onUpdate({ innerRadiusRatio: percent / 100 })
            }
            step={5}
            value={innerRadius}
            valueText={`${innerRadius}%`}
          />
        </>
      )}
      {layer.shapeType === "rect" && (
        <CornerRadiusField
          cornerRadius={layer.cornerRadius}
          label="Corner Radius"
          onChange={(cornerRadius) => onUpdate({ cornerRadius })}
        />
      )}
    </>
  );
}
