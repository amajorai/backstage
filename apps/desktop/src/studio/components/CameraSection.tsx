import {
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUpLeft,
  ArrowUpRight,
  Circle,
  Square,
  SquareRoundCorner,
} from "lucide-react";
import { InspectorSection } from "@/studio/components/InspectorSection";
import { SegmentedField } from "@/studio/components/SegmentedField";
import { SliderField } from "@/studio/components/SliderField";
import { SwitchField } from "@/studio/components/SwitchField";
import { formatPercent } from "@/studio/lib/format";
import {
  useVideoEditor,
  useVideoEditorStore,
} from "@/studio/stores/video-editor-store";
import type { CameraCorner, CameraShape } from "@/studio/types";

const ICON_CLASS = "size-3.5";

const SHAPE_OPTIONS = [
  {
    value: "circle" as CameraShape,
    label: "Circle",
    icon: <Circle aria-hidden="true" className={ICON_CLASS} />,
  },
  {
    value: "rounded" as CameraShape,
    label: "Rounded",
    icon: <SquareRoundCorner aria-hidden="true" className={ICON_CLASS} />,
  },
  {
    value: "square" as CameraShape,
    label: "Square",
    icon: <Square aria-hidden="true" className={ICON_CLASS} />,
  },
];

const CORNER_OPTIONS = [
  {
    value: "top-left" as CameraCorner,
    label: "Top left",
    icon: <ArrowUpLeft aria-hidden="true" className={ICON_CLASS} />,
  },
  {
    value: "top-right" as CameraCorner,
    label: "Top right",
    icon: <ArrowUpRight aria-hidden="true" className={ICON_CLASS} />,
  },
  {
    value: "bottom-left" as CameraCorner,
    label: "Bottom left",
    icon: <ArrowDownLeft aria-hidden="true" className={ICON_CLASS} />,
  },
  {
    value: "bottom-right" as CameraCorner,
    label: "Bottom right",
    icon: <ArrowDownRight aria-hidden="true" className={ICON_CLASS} />,
  },
];

/** Camera bubble settings. Renders nothing for a project without a camera. */
export const CameraSection = () => {
  const store = useVideoEditorStore();
  const hasCamera = useVideoEditor(
    (state) => state.project.sources.camera !== undefined
  );
  const camera = useVideoEditor((state) => state.edit.camera);
  const update = store.getState().updateCamera;

  if (!hasCamera) {
    return null;
  }
  const disabled = !camera.show;

  return (
    <InspectorSection title="Camera">
      <SwitchField
        checked={camera.show}
        label="Show camera"
        onChange={(show) =>
          update({ show }, show ? "Show camera" : "Hide camera")
        }
      />
      <SegmentedField
        disabled={disabled}
        iconOnly
        label="Shape"
        onChange={(shape) => update({ shape }, "Camera shape")}
        options={SHAPE_OPTIONS}
        value={camera.shape}
      />
      <SegmentedField
        disabled={disabled}
        iconOnly
        label="Position"
        onChange={(corner) =>
          update({ corner, position: undefined }, "Camera position")
        }
        options={CORNER_OPTIONS}
        value={camera.corner}
      />
      <SliderField
        disabled={disabled}
        format={formatPercent}
        historyLabel="Camera size"
        label="Size"
        max={0.5}
        min={0.08}
        onChange={(size) => update({ size }, "Camera size")}
        step={0.01}
        value={camera.size}
      />
      <SliderField
        disabled={disabled}
        format={formatPercent}
        historyLabel="Camera size during zoom"
        label="Size during zoom"
        max={1}
        min={0.5}
        onChange={(scaleDuringZoom) =>
          update({ scaleDuringZoom }, "Camera size during zoom")
        }
        step={0.01}
        value={camera.scaleDuringZoom}
      />
      <SwitchField
        checked={camera.mirror}
        disabled={disabled}
        label="Mirror"
        onChange={(mirror) => update({ mirror }, "Mirror camera")}
      />
    </InspectorSection>
  );
};
