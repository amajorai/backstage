// The layout of a style by hand: shape, border, background, and the camera
// and cursor, which a style can also leave as they are.

import { ColorField } from "@/studio/components/ColorField";
import { SliderField } from "@/studio/components/SliderField";
import { SwitchField } from "@/studio/components/SwitchField";
import { FieldGroup } from "@/studio/components/title-style-fields";
import { formatPercent } from "@/studio/lib/format";
import type { LayoutRule } from "@/studio/presets/edit-style/types";
import { ASPECT_RATIOS } from "@/studio/presets/layout-look";
import {
  ChoiceField,
  type PartFieldsProps,
} from "@/studio/references/components/choice-field";
import type {
  BackgroundStyle,
  CameraCorner,
  CameraSettings,
  CameraShape,
  CursorSettings,
  FrameStyle,
} from "@/studio/types";

type BackgroundType = BackgroundStyle["type"];

const SHAPES = ASPECT_RATIOS.map((value) => ({
  value,
  label: value === "auto" ? "As recorded" : value,
}));

const CAMERA_SHAPES: readonly { value: CameraShape; label: string }[] = [
  { value: "circle", label: "Circle" },
  { value: "rounded", label: "Rounded" },
  { value: "square", label: "Square" },
];

const CAMERA_CORNERS: readonly { value: CameraCorner; label: string }[] = [
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];

const BACKGROUNDS: readonly { value: BackgroundType; label: string }[] = [
  { value: "none", label: "None" },
  { value: "color", label: "One colour" },
  { value: "gradient", label: "Gradient" },
];
const PICTURE = { value: "image", label: "Picture" } as const;

/** What each kind starts with. A picture only comes with a saved layout. */
const NEW_BACKGROUNDS: Record<
  Exclude<BackgroundType, "image">,
  BackgroundStyle
> = {
  none: { type: "none" },
  color: { type: "color", color: "#0f172a" },
  gradient: { type: "gradient", from: "#5c0a1c", to: "#c21a34", angle: 160 },
};

const FULL_TURN = 360;

interface BackgroundFieldsProps {
  background: BackgroundStyle;
  onChange: (background: BackgroundStyle) => void;
}

const BackgroundFields = ({ background, onChange }: BackgroundFieldsProps) => (
  <>
    <ChoiceField
      label="Background"
      onChange={(type) => {
        if (type !== "image" && type !== background.type) {
          onChange(NEW_BACKGROUNDS[type]);
        }
      }}
      options={
        background.type === "image" ? [...BACKGROUNDS, PICTURE] : BACKGROUNDS
      }
      value={background.type}
    />
    {background.type === "color" ? (
      <ColorField
        historyLabel="Background colour"
        label="Colour"
        onChange={(color) => onChange({ type: "color", color })}
        value={background.color}
      />
    ) : null}
    {background.type === "gradient" ? (
      <>
        <div className="flex gap-2">
          <ColorField
            historyLabel="Gradient colour"
            label="From"
            onChange={(from) => onChange({ ...background, from })}
            value={background.from}
          />
          <ColorField
            historyLabel="Gradient colour"
            label="To"
            onChange={(to) => onChange({ ...background, to })}
            value={background.to}
          />
        </div>
        <SliderField
          format={(angle) => `${Math.round(angle)}°`}
          historyLabel="Gradient direction"
          label="Direction"
          max={FULL_TURN}
          min={0}
          onChange={(angle) => onChange({ ...background, angle })}
          step={5}
          value={background.angle}
        />
      </>
    ) : null}
  </>
);

const FrameFields = ({ value, onChange }: PartFieldsProps<FrameStyle>) => {
  const noBorder = value.background.type === "none";
  return (
    <FieldGroup title="Frame">
      <ChoiceField
        label="Shape"
        onChange={(aspect) => onChange({ aspect })}
        options={SHAPES}
        value={value.aspect}
      />
      <BackgroundFields
        background={value.background}
        onChange={(background) => onChange({ background })}
      />
      <SliderField
        disabled={noBorder}
        format={formatPercent}
        historyLabel="Border"
        label="Border"
        max={0.4}
        min={0}
        onChange={(padding) => onChange({ padding })}
        step={0.005}
        value={value.padding}
      />
      <SliderField
        disabled={noBorder}
        format={formatPercent}
        historyLabel="Corner radius"
        label="Corner radius"
        max={0.5}
        min={0}
        onChange={(radius) => onChange({ radius })}
        step={0.005}
        value={value.radius}
      />
      <SliderField
        disabled={noBorder}
        format={formatPercent}
        historyLabel="Shadow"
        label="Shadow"
        max={1}
        min={0}
        onChange={(shadow) => onChange({ shadow })}
        step={0.01}
        value={value.shadow}
      />
    </FieldGroup>
  );
};

const CameraFields = ({ value, onChange }: PartFieldsProps<CameraSettings>) => (
  <>
    <SwitchField
      checked={value.show}
      label="Show camera"
      onChange={(show) => onChange({ show })}
    />
    {value.show ? (
      <>
        <ChoiceField
          label="Shape"
          onChange={(shape) => onChange({ shape })}
          options={CAMERA_SHAPES}
          value={value.shape}
        />
        <ChoiceField
          label="Corner"
          onChange={(corner) => onChange({ corner, position: undefined })}
          options={CAMERA_CORNERS}
          value={value.corner}
        />
        <SliderField
          format={formatPercent}
          historyLabel="Camera size"
          label="Size"
          max={0.5}
          min={0.08}
          onChange={(size) => onChange({ size })}
          step={0.01}
          value={value.size}
        />
      </>
    ) : null}
  </>
);

const CursorFields = ({ value, onChange }: PartFieldsProps<CursorSettings>) => (
  <>
    <SwitchField
      checked={value.show}
      label="Show cursor"
      onChange={(show) => onChange({ show })}
    />
    {value.show ? (
      <>
        <SliderField
          format={(size) => `${size.toFixed(1)}x`}
          historyLabel="Cursor size"
          label="Size"
          max={4}
          min={0.5}
          onChange={(size) => onChange({ size })}
          step={0.1}
          value={value.size}
        />
        <SwitchField
          checked={value.clickEffect}
          label="Click effect"
          onChange={(clickEffect) => onChange({ clickEffect })}
        />
      </>
    ) : null}
  </>
);

export const LayoutFields = ({
  value,
  onChange,
}: PartFieldsProps<LayoutRule>) => (
  <>
    <FrameFields
      onChange={(patch) => onChange({ frame: { ...value.frame, ...patch } })}
      value={value.frame}
    />
    <div className="flex flex-col gap-3">
      <FieldGroup title="Camera">
        <SwitchField
          checked={value.keepCamera}
          label="Leave the camera as it is"
          onChange={(keepCamera) => onChange({ keepCamera })}
        />
        {value.keepCamera ? null : (
          <CameraFields
            onChange={(patch) =>
              onChange({ camera: { ...value.camera, ...patch } })
            }
            value={value.camera}
          />
        )}
      </FieldGroup>
      <FieldGroup title="Cursor">
        <SwitchField
          checked={value.keepCursor}
          label="Leave the cursor as it is"
          onChange={(keepCursor) => onChange({ keepCursor })}
        />
        {value.keepCursor ? null : (
          <CursorFields
            onChange={(patch) =>
              onChange({ cursor: { ...value.cursor, ...patch } })
            }
            value={value.cursor}
          />
        )}
      </FieldGroup>
    </div>
  </>
);
