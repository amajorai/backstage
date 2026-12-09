import { useEffect } from "react";
import { sileo } from "sileo";
import { PresetList } from "@/components/presets/preset-list";
import { click as playClick, error as playError } from "@/lib/sounds";
import { InspectorSection } from "@/studio/components/InspectorSection";
import { describeCaptionStyle } from "@/studio/presets/caption-style";
import { describeLayoutLook } from "@/studio/presets/layout-swatch";
import {
  applyCaptionStylePreset,
  applyLayoutPreset,
  deleteCaptionStylePreset,
  deleteLayoutPreset,
  saveCaptionStylePreset,
  saveLayoutPreset,
  updateCaptionStylePreset,
  updateLayoutPreset,
} from "@/studio/presets/preset-actions";
import {
  CaptionStyleSwatch,
  LayoutSwatch,
} from "@/studio/presets/preset-swatches";
import {
  useCaptionStylePresetsStore,
  useLayoutPresetsStore,
} from "@/studio/presets/studio-preset-stores";
import { useVideoEditorStore } from "@/studio/stores/video-editor-store";

/**
 * Saved looks shared by every project: layouts (frame, background, camera
 * and cursor) and caption styles. Applying one is a single undo step.
 */
export const PresetsSection = () => {
  const editor = useVideoEditorStore();
  const layouts = useLayoutPresetsStore();
  const captionStyles = useCaptionStylePresetsStore();

  useEffect(() => {
    layouts.load().catch(() => undefined);
    captionStyles.load().catch(() => undefined);
  }, [layouts.load, captionStyles.load]);

  return (
    <InspectorSection title="Presets">
      <PresetList
        describe={describeLayoutLook}
        kindLabel="layout"
        loaded={layouts.loaded}
        lock={layouts.lock}
        nameBase="Layout"
        onApply={async (preset) => {
          const { imageMissing } = await applyLayoutPreset(editor, preset);
          if (imageMissing) {
            playError();
            sileo.warning({
              title: "The background image is missing",
              description: `"${preset.name}" was applied with this video's own background. Choose an image and use Update from current to fix the preset.`,
            });
            return;
          }
          playClick();
        }}
        onDelete={(preset) => deleteLayoutPreset(preset.id)}
        onRename={(preset, name) => layouts.rename(preset.id, name)}
        onSave={async (name) => {
          await saveLayoutPreset(editor, name);
        }}
        onUpdate={(preset) => updateLayoutPreset(editor, preset.id)}
        presets={layouts.presets}
        renderSwatch={(look) => <LayoutSwatch look={look} />}
        title="Layouts"
      />
      <PresetList
        describe={describeCaptionStyle}
        kindLabel="caption style"
        loaded={captionStyles.loaded}
        lock={captionStyles.lock}
        nameBase="Caption style"
        onApply={(preset) => {
          applyCaptionStylePreset(editor, preset);
          playClick();
        }}
        onDelete={(preset) => deleteCaptionStylePreset(preset.id)}
        onRename={(preset, name) => captionStyles.rename(preset.id, name)}
        onSave={async (name) => {
          await saveCaptionStylePreset(editor, name);
        }}
        onUpdate={(preset) => updateCaptionStylePreset(editor, preset.id)}
        presets={captionStyles.presets}
        renderSwatch={(style) => <CaptionStyleSwatch style={style} />}
        title="Caption styles"
      />
    </InspectorSection>
  );
};
