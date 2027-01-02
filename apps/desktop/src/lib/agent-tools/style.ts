// Handlers of the style tools (`src-tauri/tools/style.json`): reference
// videos, the styles made from them, and a style on the open video. They call
// the same actions as the Styles page and the editor, so an agent and the
// user see the same lists and every apply is one undo step.
//
// What needs a window comes in through `StyleToolHost`; the real one is in
// `style-host.ts`.

import type { Preset } from "@/lib/presets/preset-collection";
import {
  fileExtension,
  IMPORT_VIDEO_EXTENSIONS,
} from "@/studio/lib/import-video";
import {
  applyEditStyleToEditor,
  checkEditorStyle,
} from "@/studio/presets/edit-style/edit-style-actions";
import { useEditStylesStore } from "@/studio/presets/edit-style/edit-style-store";
import {
  type EditStyle,
  STYLE_PART_KEYS,
  type StyleCheck,
} from "@/studio/presets/edit-style/types";
import { makeStyle } from "@/studio/references/make-style";
import { useReadingStore } from "@/studio/references/reading-store";
import {
  type AddReferencesResult,
  addReferenceFiles,
  addReferenceLinks,
} from "@/studio/references/reference-actions";
import { useReferenceCollectionsStore } from "@/studio/references/references-store";
import { addStyle } from "@/studio/references/style-actions";
import type {
  ReferenceCollection,
  VideoReference,
} from "@/studio/references/types";
import { linksFromArgs, linkWaitsFor } from "./style-links";
import { startingStyle } from "./style-parts-tool";
import { partsFromArgs, styleFromArgs } from "./style-tool-args";
import { applyToRecordings } from "./style-videos-tool";
import {
  fail,
  ok,
  okWithImage,
  str,
  strList,
  type ToolArgs,
  type ToolHandlerTable,
  type ToolImage,
} from "./types";
import { isOutcome, resolveVideo, type VideoToolHost } from "./video";

export interface StyleToolHost extends VideoToolHost {
  /** One still of a reference video, as kept on disk. */
  loadStill: (referenceId: string, frame: string) => Promise<ToolImage>;
}

const NO_COLLECTION =
  "There is no such collection. Call backstage_list_references for the ids.";
const NO_REFERENCE =
  "There is no such video in this collection. Call backstage_list_references for the ids.";
const NO_STYLE =
  "There is no such style. Call backstage_list_styles for the ids.";
const TOOLS_MISSING =
  "Backstage has to download its video tools before it can read videos. Ask the user to open the Styles page and set them up.";

/** Another computer on the network, or a device: never opened for an agent. */
const NETWORK_PATH = /^[\\/]{2}/;

const seconds = (ms: number): number => Math.round(ms / 10) / 100;

/** Why this path cannot be a reference, or null. */
const pathProblem = (path: string): string | null => {
  if (NETWORK_PATH.test(path)) {
    return `${path} is on another computer. Copy the video to this one first.`;
  }
  return IMPORT_VIDEO_EXTENSIONS.includes(fileExtension(path))
    ? null
    : `${path} is not a video file.`;
};

const loadCollections = async (): Promise<Preset<ReferenceCollection>[]> => {
  await useReferenceCollectionsStore.getState().load();
  return useReferenceCollectionsStore.getState().presets;
};

const loadStyles = async (): Promise<Preset<EditStyle>[]> => {
  await useEditStylesStore.getState().load();
  return useEditStylesStore.getState().presets;
};

const findStyle = async (
  args: ToolArgs
): Promise<Preset<EditStyle> | undefined> => {
  const styles = await loadStyles();
  return styles.find(({ id }) => id === str(args, "styleId"));
};

const findReference = async (
  args: ToolArgs
): Promise<VideoReference | string> => {
  const collections = await loadCollections();
  const collection = collections.find(
    ({ id }) => id === str(args, "collectionId")
  );
  if (!collection) {
    return NO_COLLECTION;
  }
  return (
    collection.value.references.find(
      ({ id }) => id === str(args, "referenceId")
    ) ?? NO_REFERENCE
  );
};

/** How far one video is, and its main numbers once it is read. */
const referenceInfo = (reference: VideoReference): Record<string, unknown> => {
  const { reading } = useReadingStore.getState();
  const { durationMs, measurement, problem, source } = reference;
  const waitsFor = linkWaitsFor(reference);
  return {
    referenceId: reference.id,
    title: reference.title,
    status: reference.status,
    ...(source.type === "link" ? { link: source.url } : {}),
    ...(waitsFor ? { waitsFor } : {}),
    ...(reading?.referenceId === reference.id
      ? { progress: reading.fraction }
      : {}),
    ...(problem ? { problem } : {}),
    ...(durationMs ? { durationSeconds: seconds(durationMs) } : {}),
    ...(measurement
      ? {
          found: {
            cutsPerMinute: measurement.pace?.value.cutsPerMinute ?? null,
            captions: measurement.captions !== null,
            titles: measurement.titles.length,
            zoomsPerMinute: measurement.zooms?.value.zoomsPerMinute ?? null,
            loudnessLufs: measurement.sound?.value.loudness ?? null,
            aspect: measurement.layout?.value.aspect ?? null,
          },
        }
      : {}),
  };
};

const addedInfo = (reference: VideoReference): Record<string, unknown> => {
  const waitsFor = linkWaitsFor(reference);
  return {
    referenceId: reference.id,
    title: reference.title,
    ...(waitsFor ? { waitsFor } : {}),
    ...(reference.problem ? { problem: reference.problem } : {}),
  };
};

const styleInfo = ({
  id,
  name,
  value,
}: Preset<EditStyle>): Record<string, unknown> => ({
  styleId: id,
  name,
  parts: Object.fromEntries(
    STYLE_PART_KEYS.flatMap((key) => {
      const part = value[key];
      return part ? [[key, part.on ? "on" : "off"]] : [];
    })
  ),
});

const fullStyle = (style: Preset<EditStyle>): Record<string, unknown> => ({
  styleId: style.id,
  name: style.name,
  style: style.value,
});

const checkResult = (
  projectId: string,
  checks: readonly StyleCheck[]
): Record<string, unknown> => ({
  projectId,
  matching: checks.filter(({ matches }) => matches).length,
  total: checks.length,
  checks,
});

export const createStyleHandlers = (host: StyleToolHost): ToolHandlerTable => ({
  backstage_add_reference_videos: async (args) => {
    const paths = strList(args, "paths") ?? [];
    const problems = paths.flatMap((path) => pathProblem(path) ?? []);
    if (problems.length > 0) {
      return fail(problems.join("\n"));
    }
    const collectionId = str(args, "collectionId") ?? null;
    const collections = await loadCollections();
    if (collectionId && !collections.some(({ id }) => id === collectionId)) {
      return fail(NO_COLLECTION);
    }
    const found = await linksFromArgs(args);
    if (paths.length === 0 && found.links.length === 0) {
      return fail(
        found.problems.join("\n") || "Give paths of video files, or links."
      );
    }
    const results: AddReferencesResult[] = [];
    if (paths.length > 0) {
      results.push(
        await addReferenceFiles({
          collectionId,
          collectionName: str(args, "collectionName"),
          files: paths.map((path) => ({ path })),
        })
      );
    }
    if (found.links.length > 0) {
      results.push(
        await addReferenceLinks({
          collectionId: results[0]?.collectionId ?? collectionId,
          collectionName: str(args, "collectionName"),
          links: found.links,
        })
      );
    }
    return ok({
      collectionId: results[0]?.collectionId,
      added: results.flatMap(({ added }) => added.map(addedInfo)),
      alreadyThere: results.reduce((sum, { skipped }) => sum + skipped, 0),
      ...(found.problems.length > 0 ? { notAdded: found.problems } : {}),
    });
  },

  backstage_list_references: async (args) => {
    const wanted = str(args, "collectionId");
    const collections = (await loadCollections()).filter(
      ({ id }) => wanted === undefined || id === wanted
    );
    if (wanted !== undefined && collections.length === 0) {
      return fail(NO_COLLECTION);
    }
    return ok({
      ...(useReadingStore.getState().toolsMissing
        ? { problem: TOOLS_MISSING }
        : {}),
      collections: collections.map(({ id, name, value }) => ({
        collectionId: id,
        name,
        references: value.references.map(referenceInfo),
      })),
    });
  },

  backstage_get_reference: async (args) => {
    const reference = await findReference(args);
    if (typeof reference === "string") {
      return fail(reference);
    }
    const { measurement } = reference;
    return ok({
      ...referenceInfo(reference),
      ...(measurement ? { measurement } : {}),
    });
  },

  backstage_show_reference_still: async (args) => {
    const reference = await findReference(args);
    if (typeof reference === "string") {
      return fail(reference);
    }
    const frame = str(args, "frame") ?? "";
    return okWithImage(
      { referenceId: reference.id, title: reference.title, frame },
      await host.loadStill(reference.id, frame)
    );
  },

  backstage_make_style: async (args) => {
    const collectionId = str(args, "collectionId") ?? "";
    const collections = await loadCollections();
    if (!collections.some(({ id }) => id === collectionId)) {
      return fail(NO_COLLECTION);
    }
    return ok(fullStyle(await makeStyle(collectionId, str(args, "name"))));
  },

  backstage_list_styles: async () =>
    ok({ styles: (await loadStyles()).map(styleInfo) }),

  backstage_get_style: async (args) => {
    const style = await findStyle(args);
    return style ? ok(fullStyle(style)) : fail(NO_STYLE);
  },

  backstage_save_style: async (args) => {
    const styleId = str(args, "styleId");
    const name = str(args, "name")?.trim();
    if (styleId === undefined) {
      if (!name) {
        return fail("A new style needs a name.");
      }
      const value = styleFromArgs(
        args,
        await startingStyle(args, undefined, await loadStyles())
      );
      return value
        ? ok(fullStyle(await addStyle(name, value)))
        : fail(
            `A new style needs at least one of ${STYLE_PART_KEYS.join(", ")}.`
          );
    }
    const style = await findStyle(args);
    if (!style) {
      return fail(NO_STYLE);
    }
    const store = useEditStylesStore.getState();
    const value = styleFromArgs(
      args,
      await startingStyle(args, style.value, await loadStyles())
    );
    if (value) {
      await store.replaceValue(styleId, value);
    }
    if (name) {
      await store.rename(styleId, name);
    }
    const changed = await findStyle(args);
    return changed ? ok(fullStyle(changed)) : fail(NO_STYLE);
  },

  backstage_apply_style: async (args) => {
    const style = await findStyle(args);
    if (!style) {
      return fail(NO_STYLE);
    }
    const parts = partsFromArgs(args);
    const recordings = strList(args, "recordings") ?? [];
    if (recordings.length > 0) {
      return ok(
        await applyToRecordings(recordings, style.value, parts, host.context)
      );
    }
    const video = resolveVideo(host, args);
    if (isOutcome(video)) {
      return video;
    }
    const checks = await applyEditStyleToEditor(
      video.editor,
      style.value,
      parts,
      host.context
    );
    return ok(checkResult(video.projectId, checks));
  },

  backstage_check_style: async (args) => {
    const style = await findStyle(args);
    if (!style) {
      return fail(NO_STYLE);
    }
    const video = resolveVideo(host, args);
    if (isOutcome(video)) {
      return video;
    }
    const checks = await checkEditorStyle(
      video.editor,
      style.value,
      host.context
    );
    return ok(checkResult(video.projectId, checks));
  },
});
