// The titles of an edit in a style: every title gets the look, and a video
// without a title at the start gets one with the project's name. Pure.

import { mainTrackDuration } from "@/studio/lib/editing/main-track";
import { editingContextOf, editTracks } from "@/studio/lib/editing/media";
import { itemEnd, placeItem, updateItem } from "@/studio/lib/editing/tracks";
import type { TitleRule } from "@/studio/presets/edit-style/types";
import {
  applyTitleStyle,
  captureTitleStyle,
  sanitizeTitleStyle,
  type TitleStyle,
  titleFromStyle,
} from "@/studio/presets/title-style";
import { HOOK_MS } from "@/studio/references/types";
import {
  DEFAULT_TRANSFORM,
  type StudioProject,
  type TextItem,
  type VideoEdit,
} from "@/studio/types";

/** A name the app gave, which says nothing about the video. */
const AUTOMATIC_NAME = /^(?:recording \d|untitled|new (?:video|project)|$)/i;

export interface TitleContext {
  project: Pick<StudioProject, "name" | "sources">;
  createId: () => string;
}

/** The titles a style may change: none on a locked track. */
export const titlesOf = (edit: VideoEdit): TextItem[] =>
  editTracks(edit).flatMap((track) =>
    track.locked
      ? []
      : track.items.filter((item): item is TextItem => item.type === "text")
  );

const allTitles = (edit: VideoEdit): TextItem[] =>
  editTracks(edit).flatMap((track) =>
    track.items.filter((item): item is TextItem => item.type === "text")
  );

export const hasOpeningTitle = (edit: VideoEdit): boolean =>
  allTitles(edit).some((title) => title.start < HOOK_MS);

/** What an opening title says, or null while the project has no name of its own. */
export const openingTitleText = (
  rule: TitleRule,
  { project }: Pick<TitleContext, "project">
): string | null => {
  const name = project.name.trim();
  if (AUTOMATIC_NAME.test(name)) {
    return null;
  }
  return rule.uppercase ? name.toLocaleUpperCase() : name;
};

const showsWith = (title: TextItem, others: readonly TextItem[]): boolean =>
  others.some(
    (other) =>
      other.id !== title.id &&
      other.start < itemEnd(title) &&
      itemEnd(other) > title.start
  );

/** The look at the title's own place and side. */
const lookInPlace = (title: TextItem, look: TitleStyle): TitleStyle => {
  const { x, y } = title.transform ?? DEFAULT_TRANSFORM;
  return {
    ...look,
    x,
    y,
    style: { ...look.style, align: title.text.align },
  };
};

/** The read of stored looks puts the fields in one order and in their limits. */
const printOf = (title: TextItem): string =>
  JSON.stringify(sanitizeTitleStyle(captureTitleStyle(title)));

/** True when the title looks as the style says, wherever it stands. */
export const hasLook = (title: TextItem, { look }: TitleRule): boolean =>
  printOf(title) === printOf(applyTitleStyle(title, lookInPlace(title, look)));

/** Two titles shown together keep their places, so they never overlap. */
const restyle = (edit: VideoEdit, rule: TitleRule): VideoEdit => {
  const everyTitle = allTitles(edit);
  let next = edit;
  for (const title of titlesOf(edit)) {
    const look = showsWith(title, everyTitle)
      ? lookInPlace(title, rule.look)
      : rule.look;
    next = updateItem(next, title.id, (item) =>
      item.type === "text" ? applyTitleStyle(item, look) : item
    );
  }
  return next;
};

export const applyTitles = (
  edit: VideoEdit,
  rule: TitleRule,
  context: TitleContext
): VideoEdit => {
  const next = restyle(edit, rule);
  const text = openingTitleText(rule, context);
  const durationMs = Math.min(
    rule.openingTitleMs,
    mainTrackDuration(edit.clips)
  );
  if (
    !(rule.openingTitle && text) ||
    hasOpeningTitle(edit) ||
    durationMs <= 0
  ) {
    return next;
  }
  const title = titleFromStyle(
    { ...rule.look, sample: text },
    context.createId(),
    0,
    durationMs
  );
  return placeItem(
    next,
    editingContextOf(context.project, context.createId),
    title,
    { kind: "overlay" }
  ).edit;
};
