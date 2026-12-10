import { Button } from "@repo/ui/button";
import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { ArrowDownToLine, ArrowUpToLine, FileDown, Minus } from "lucide-react";
import { sileo } from "sileo";
import { logger } from "@/lib/logger";
import * as sounds from "@/lib/sounds";
import {
  speechTranscript,
  subtitleFile,
  updateCaptions,
} from "@/studio/ai/actions";
import {
  CaptionAnimationFields,
  type CaptionPatch,
  CaptionTextFields,
} from "@/studio/components/caption-style-fields";
import { CaptionStylePreview } from "@/studio/components/caption-style-preview";
import { InspectorSection } from "@/studio/components/InspectorSection";
import { SegmentedField } from "@/studio/components/SegmentedField";
import { SliderField } from "@/studio/components/SliderField";
import { SwitchField } from "@/studio/components/SwitchField";
import { formatPercent } from "@/studio/lib/format";
import {
  useVideoEditor,
  useVideoEditorStore,
  type VideoEditorStore,
} from "@/studio/stores/video-editor-store";
import {
  type CaptionPosition,
  MAX_CAPTION_SIZE,
  MAX_CAPTION_WORDS,
  MIN_CAPTION_SIZE,
  MIN_CAPTION_WORDS,
} from "@/studio/types";

const POSITION_OPTIONS = [
  {
    value: "bottom" as CaptionPosition,
    label: "Bottom",
    icon: <ArrowDownToLine aria-hidden="true" className="size-3.5" />,
  },
  {
    value: "middle" as CaptionPosition,
    label: "Middle",
    icon: <Minus aria-hidden="true" className="size-3.5" />,
  },
  {
    value: "top" as CaptionPosition,
    label: "Top",
    icon: <ArrowUpToLine aria-hidden="true" className="size-3.5" />,
  },
];

/** Sample words of the style preview. */
const PREVIEW_WORDS = ["Make", "every", "word", "pop"] as const;

const FORMAT_NAMES = { srt: "SubRip subtitles", vtt: "WebVTT subtitles" };

const safeFileName = (name: string): string =>
  name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "captions";

/** Asks where to save, then writes the SRT or VTT file of the current edit. */
const exportSubtitles = async (
  store: VideoEditorStore,
  format: "srt" | "vtt"
): Promise<void> => {
  const text = subtitleFile(store, format);
  if (text === null) {
    return;
  }
  const path = await save({
    defaultPath: `${safeFileName(store.getState().project.name)}.${format}`,
    filters: [{ name: FORMAT_NAMES[format], extensions: [format] }],
  });
  if (!path) {
    return;
  }
  try {
    await writeTextFile(path, text);
    sounds.success();
    sileo.success({ title: "Subtitles saved", description: path });
  } catch (error) {
    // The path and the error only: never the caption text.
    logger.error({ err: error, format }, "[Captions] Could not save subtitles");
    sounds.error();
    sileo.error({
      title: "The subtitles could not be saved",
      description: error instanceof Error ? error.message : String(error),
    });
  }
};

/** Captions from the transcript, drawn in the preview and burned into the export. */
export const CaptionsSection = () => {
  const store = useVideoEditorStore();
  const captions = useVideoEditor((state) => state.edit.captions);
  const hasTranscript = useVideoEditor(
    (state) => (state.project.transcripts?.length ?? 0) > 0
  );
  const usable = hasTranscript && speechTranscript(store) !== null;
  const off = !(usable && captions.enabled);
  const change: CaptionPatch = (patch, label) =>
    updateCaptions(store, patch, label);

  return (
    <InspectorSection title="Captions">
      {usable ? null : (
        <p className="text-muted-foreground text-xs">
          Transcribe the recording first. Captions are made from the transcript.
        </p>
      )}
      <SwitchField
        checked={captions.enabled}
        description="Shown in the preview and burned into the export."
        disabled={!usable}
        label="Show captions"
        onChange={(enabled) =>
          updateCaptions(
            store,
            { enabled },
            enabled ? "Captions on" : "Captions off"
          )
        }
      />
      <CaptionStylePreview
        className="h-auto w-full rounded-md border border-foreground/10"
        height={180}
        look={captions}
        replayOnChange
        width={320}
        words={PREVIEW_WORDS}
      />
      <SegmentedField
        disabled={off}
        label="Position"
        onChange={(position) =>
          updateCaptions(store, { position }, "Caption position")
        }
        options={POSITION_OPTIONS}
        value={captions.position}
      />
      <SliderField
        disabled={off}
        format={formatPercent}
        historyLabel="Caption size"
        label="Size"
        max={MAX_CAPTION_SIZE}
        min={MIN_CAPTION_SIZE}
        onChange={(size) => updateCaptions(store, { size }, "Caption size")}
        step={0.005}
        value={captions.size}
      />
      <SliderField
        disabled={off}
        format={(value) => `${Math.round(value)}`}
        historyLabel="Words per line"
        label="Most words per line"
        max={MAX_CAPTION_WORDS}
        min={MIN_CAPTION_WORDS}
        onChange={(maxWordsPerLine) =>
          updateCaptions(store, { maxWordsPerLine }, "Words per line")
        }
        step={1}
        value={captions.maxWordsPerLine}
      />
      <CaptionAnimationFields
        captions={captions}
        disabled={off}
        onChange={change}
      />
      <CaptionTextFields captions={captions} disabled={off} onChange={change} />
      <div className="flex gap-2">
        {(["srt", "vtt"] as const).map((format) => (
          <Button
            className="flex-1"
            disabled={!usable}
            key={format}
            onClick={() => {
              sounds.click();
              exportSubtitles(store, format).catch(() => undefined);
            }}
            size="sm"
            variant="secondary"
          >
            <FileDown />
            {`Export ${format.toUpperCase()}`}
          </Button>
        ))}
      </div>
    </InspectorSection>
  );
};
