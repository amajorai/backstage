// An edit in a style. Pure: the same edit, style and context always give the
// same result, and a part that is switched off or missing changes nothing.

import type { TimeRange } from "@/studio/lib/timeline";
import {
  applyCaptionStyle,
  type CaptionStyle,
} from "@/studio/presets/caption-style";
import { applyPace } from "@/studio/presets/edit-style/pace";
import { applyTitles } from "@/studio/presets/edit-style/titles";
import type {
  EditStyle,
  LayoutRule,
  StylePart,
  StylePartKey,
} from "@/studio/presets/edit-style/types";
import { applyLayoutLook } from "@/studio/presets/layout-look";
import type { StudioProject, TranscriptWord, VideoEdit } from "@/studio/types";

/** What a style has to know of the video besides its edit. */
export interface StyleContext {
  project: StudioProject;
  /** Quiet parts of the recording, source time. */
  silences: TimeRange[];
  /** Words of the transcript, source time; empty without one. */
  words: TranscriptWord[];
  createId: () => string;
}

const applyLayout = (edit: VideoEdit, rule: LayoutRule): VideoEdit => {
  const next = applyLayoutLook(edit, rule);
  return {
    ...next,
    camera: rule.keepCamera ? edit.camera : next.camera,
    cursor: rule.keepCursor ? edit.cursor : next.cursor,
  };
};

/** Captions come on with the style once there are words to show. */
const applyCaptions = (
  edit: VideoEdit,
  style: CaptionStyle,
  { words }: Pick<StyleContext, "words">
): VideoEdit => {
  const next = applyCaptionStyle(edit, style);
  return words.length > 0
    ? { ...next, captions: { ...next.captions, enabled: true } }
    : next;
};

export const applyEditStyle = (
  edit: VideoEdit,
  style: EditStyle,
  context: StyleContext
): VideoEdit => {
  let next = edit;
  // The pace first: the opening title is as long as the video allows.
  if (style.pace?.on && edit.mainTrack?.locked !== true) {
    next = applyPace(next, style.pace.value, {
      silences: context.silences,
      words: context.words,
      sourceDurationMs: context.project.sources.display?.durationMs ?? 0,
      createId: context.createId,
    });
  }
  if (style.layout?.on) {
    next = applyLayout(next, style.layout.value);
  }
  if (style.captions?.on) {
    next = applyCaptions(next, style.captions.value, context);
  }
  if (style.titles?.on) {
    next = applyTitles(next, style.titles.value, context);
  }
  return next;
};

const choose = <T>(
  part: StylePart<T> | null,
  on: boolean
): StylePart<T> | null => (part ? { ...part, on } : null);

/** The style with exactly these parts on, also ones it has switched off. */
export const withParts = (
  style: EditStyle,
  parts: readonly StylePartKey[]
): EditStyle => ({
  ...style,
  pace: choose(style.pace, parts.includes("pace")),
  captions: choose(style.captions, parts.includes("captions")),
  layout: choose(style.layout, parts.includes("layout")),
  titles: choose(style.titles, parts.includes("titles")),
});
