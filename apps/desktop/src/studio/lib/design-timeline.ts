// Switching one project between image mode and timeline mode, like Canva.
//
// - Image to timeline: the design's pages are drawn as pictures and made into
//   the screen track of a video project (Rust `studio_import_stills`), each
//   page shown for 5 seconds. The first switch creates the video project; a
//   later switch after the pages changed makes the track again and keeps the
//   timeline edits (cuts, titles, music) that still fit.
// - Timeline to image: a video made from a design opens that design. Any
//   other video becomes a new design from the frame under the playhead, and
//   both stay linked, so the switch goes back and forth.
//
// The rules are in `design-timeline-plan.ts`; this file does the file and
// editor work.

import { appDataDir, join } from "@tauri-apps/api/path";
import {
  exists,
  mkdir,
  readFile,
  remove,
  rename,
  writeFile,
} from "@tauri-apps/plugin-fs";
import { canvasToBytes, renderPageForExport } from "@/lib/export-render";
import { logger } from "@/lib/logger";
import type { Layer } from "@/stores/use-editor-store";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { useRecordingsStore } from "@/stores/use-recordings-store";
import { useTabsStore } from "@/stores/use-tabs-store";
import {
  designTrackFileName,
  editForNewPages,
  PAGE_DURATION_MS,
  pageFileName,
  parseTimelineLink,
  TIMELINE_LINK_SCHEMA_VERSION,
  type TimelineLink,
  timelineSize,
} from "@/studio/lib/design-timeline-plan";
import { deepEqual } from "@/studio/lib/history";
import {
  buildImportedProject,
  ensureVideoTools,
} from "@/studio/lib/import-video";
import {
  createVideoElement,
  loadVideo,
  releaseVideo,
  seekVideo,
} from "@/studio/lib/media-element";
import {
  importStills,
  type RecordingResult,
  type StillFrame,
} from "@/studio/lib/native";
import { openEditorFor } from "@/studio/lib/open-editors";
import {
  loadProject,
  mediaUrl,
  saveProject,
} from "@/studio/lib/project-storage";
import { saveOpenEditor } from "@/studio/lib/save-open-editor";
import { outputToSource } from "@/studio/lib/timeline";
import { openRecordingTab, takeFinishedProject } from "@/studio/studio-actions";
import {
  BLANK_FRAME_STYLE,
  type RecordingProject,
  type StudioProject,
} from "@/studio/types";

const THUMBNAILS_FOLDER = "thumbnails";
const LINK_FILE_NAME = "timeline.json";
const WORK_FOLDER = "studio-import";
const PAGE_QUALITY = 0.94;
const FRAME_QUALITY = 0.95;
const READ_TIMEOUT_MS = 15_000;
const READ_ERRORS = {
  failed: "The video could not be read",
  timedOut: "Reading the video took too long",
};

/** A design as the image editor holds it. */
export interface DesignForTimeline {
  /** Gallery id of the design. */
  designId: string;
  name: string;
  /** The id tells which page is which when the design changes. */
  pages: { id?: string; layers: Layer[] }[];
  /** Canvas size of the design. */
  width: number;
  height: number;
}

const linkPath = async (designId: string): Promise<string> =>
  join(await appDataDir(), THUMBNAILS_FOLDER, designId, LINK_FILE_NAME);

const readLink = async (designId: string): Promise<TimelineLink | null> => {
  try {
    const path = await linkPath(designId);
    if (!(await exists(path))) {
      return null;
    }
    const text = new TextDecoder().decode(await readFile(path));
    return parseTimelineLink(JSON.parse(text));
  } catch (error) {
    logger.warn(
      { err: error, designId },
      "[DesignTimeline] Could not read the link"
    );
    return null;
  }
};

const writeLink = async (
  designId: string,
  link: Omit<TimelineLink, "schemaVersion">
): Promise<void> => {
  const data: TimelineLink = {
    schemaVersion: TIMELINE_LINK_SCHEMA_VERSION,
    ...link,
  };
  await writeFile(
    await linkPath(designId),
    new TextEncoder().encode(JSON.stringify(data))
  );
};

/** The project the link points to, when it is still in the library and still this design's. */
const linkedProject = async (
  designId: string,
  link: TimelineLink
): Promise<StudioProject | null> => {
  const recordings = useRecordingsStore.getState();
  if (!recordings.isLoaded) {
    await recordings.load();
  }
  if (!useRecordingsStore.getState().isActive(link.projectId)) {
    return null;
  }
  try {
    const project = await loadProject(link.projectDir);
    return project.id === link.projectId &&
      project.designId === designId &&
      project.sources.display
      ? project
      : null;
  } catch {
    return null;
  }
};

/** SHA-256 of what the pictures are made from: the pages and the canvas size. */
const designKeyOf = async (design: DesignForTimeline): Promise<string> => {
  const text = JSON.stringify({
    width: design.width,
    height: design.height,
    pages: design.pages.map((page) => page.layers),
  });
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
};

/** The ids of the pages in order, or undefined when a page has none. */
const pageIdsOf = (design: DesignForTimeline): string[] | undefined => {
  const ids = design.pages
    .map((page) => page.id)
    .filter((id) => id !== undefined);
  return ids.length === design.pages.length ? ids : undefined;
};

/** Draws every page and makes the pictures into a video track in a new project folder. */
const makeTrack = async (
  design: DesignForTimeline
): Promise<RecordingResult> => {
  await ensureVideoTools();
  const folder = await join(
    await appDataDir(),
    WORK_FOLDER,
    crypto.randomUUID()
  );
  await mkdir(folder, { recursive: true });
  try {
    const size = timelineSize(design.width, design.height);
    const frames: StillFrame[] = [];
    for (const [index, page] of design.pages.entries()) {
      const canvas = await renderPageForExport({
        layers: page.layers,
        sourceSize: { width: design.width, height: design.height },
        outputSize: size,
        exactSize: true,
        format: "jpeg",
        transparentBackground: false,
      });
      const path = await join(folder, pageFileName(index));
      await writeFile(
        path,
        await canvasToBytes(canvas, "image/jpeg", PAGE_QUALITY)
      );
      frames.push({ path, durationMs: PAGE_DURATION_MS });
    }
    return await importStills({ frames, projectName: design.name });
  } finally {
    await remove(folder, { recursive: true }).catch(() => undefined);
  }
};

/** First switch: a new video project made from the pages, opened in a video tab. */
const createTimeline = async (
  design: DesignForTimeline,
  key: string
): Promise<void> => {
  const result = await makeTrack(design);
  const built = buildImportedProject(result, design.name);
  const project = await saveProject(result.projectDir, {
    ...built,
    designId: design.designId,
    edit: { ...built.edit, frame: { ...BLANK_FRAME_STYLE } },
  });
  await writeLink(design.designId, {
    projectId: project.id,
    projectDir: result.projectDir,
    origin: "design",
    designKey: key,
    pageIds: pageIdsOf(design),
  });
  await takeFinishedProject(result.projectDir, project);
};

/**
 * The pages changed since the last switch: the screen track is made again
 * and the timeline edits are kept where they still fit.
 */
const refreshTimeline = async (
  design: DesignForTimeline,
  link: TimelineLink,
  key: string
): Promise<void> => {
  // The open editor owns project.json: save it and close it first. If it
  // cannot be saved, it stays open with its edits and nothing is replaced.
  const editor = openEditorFor(link.projectId);
  if (editor) {
    const reason = await saveOpenEditor(editor);
    if (reason !== null) {
      throw new Error(
        `The last changes on the timeline could not be saved, so it was not updated. ${reason}`
      );
    }
    await editor.getState().dispose();
  }
  useTabsStore.getState().closeVideoTabs(link.projectId);

  const pageIds = pageIdsOf(design);
  const result = await makeTrack(design);
  try {
    const project = await loadProject(link.projectDir);
    const old = project.sources.display;
    if (!old) {
      throw new Error("The timeline of this design has no video track");
    }
    const fileName = designTrackFileName(Date.now());
    await rename(
      await join(result.projectDir, result.display.path),
      await join(link.projectDir, fileName)
    );
    const next: StudioProject = {
      ...project,
      sources: {
        ...project.sources,
        display: { ...result.display, path: fileName },
      },
      edit: editForNewPages(project.edit, {
        oldDurationMs: old.durationMs,
        newDurationMs: result.display.durationMs,
        oldPageIds: link.pageIds,
        newPageIds: pageIds,
      }),
      // It fits the old pages, not these.
      savedUndo: undefined,
    };
    const saved = await saveProject(link.projectDir, next);
    if (old.path !== fileName) {
      await remove(await join(link.projectDir, old.path)).catch(
        () => undefined
      );
    }
    await writeLink(design.designId, {
      ...link,
      designKey: key,
      pageIds,
    });
    await takeFinishedProject(link.projectDir, saved);
  } finally {
    await remove(result.projectDir, { recursive: true }).catch(() => undefined);
  }
};

/**
 * Opens a design in timeline mode. Throws `VideoToolsMissingError` when the
 * video tools still have to be set up.
 */
export const openDesignOnTimeline = async (
  design: DesignForTimeline
): Promise<void> => {
  const link = await readLink(design.designId);
  const project = link ? await linkedProject(design.designId, link) : null;
  if (!(link && project)) {
    await createTimeline(design, await designKeyOf(design));
    return;
  }
  if (link.origin === "video") {
    // The design was taken from this video: the video is the original.
    openRecordingTab({
      id: project.id,
      projectDir: link.projectDir,
      name: project.name,
    });
    return;
  }
  const key = await designKeyOf(design);
  if (key === link.designKey) {
    // The pages look the same, so these are their ids now. A link of an older
    // version has none yet.
    const pageIds = pageIdsOf(design);
    if (pageIds && !deepEqual(pageIds, link.pageIds)) {
      await writeLink(design.designId, { ...link, pageIds }).catch((error) => {
        logger.warn(
          { err: error, designId: design.designId },
          "[DesignTimeline] Could not write the page ids"
        );
      });
    }
    openRecordingTab({
      id: project.id,
      projectDir: link.projectDir,
      name: project.name,
    });
    return;
  }
  await refreshTimeline(design, link, key);
};

/** Draws the screen frame at `sourceMs` at full size, as a JPEG data URL. */
const grabFrame = async (
  projectDir: string,
  project: RecordingProject,
  sourceMs: number
): Promise<string> => {
  const { display } = project.sources;
  const video = createVideoElement();
  try {
    await loadVideo(
      video,
      await mediaUrl(projectDir, display.path),
      READ_ERRORS,
      READ_TIMEOUT_MS
    );
    const durationMs =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration * 1000
        : display.durationMs;
    const mediaMs = Math.min(
      Math.max(0, sourceMs - display.offsetMs),
      Math.max(0, durationMs - 50)
    );
    await seekVideo(video, mediaMs / 1000, READ_ERRORS, READ_TIMEOUT_MS);
    const width = video.videoWidth || display.width;
    const height = video.videoHeight || display.height;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("This system cannot draw the video frame");
    }
    context.drawImage(video, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", FRAME_QUALITY);
  } finally {
    releaseVideo(video);
  }
};

/** The video side of the switch, as the open video editor holds it. */
export interface TimelineForDesign {
  projectDir: string;
  project: RecordingProject;
  /** Playhead in output time. */
  playheadMs: number;
  /** Stores the link in the open editor's project (saved with it). */
  setDesignId: (designId: string) => void;
}

const openDesign = (designId: string): boolean => {
  const item = useGalleryStore
    .getState()
    .thumbnails.find((thumbnail) => thumbnail.id === designId);
  if (!item) {
    return false;
  }
  useTabsStore.getState().openTab(item);
  return true;
};

/** Opens a video in image mode: its design, or a new one from the frame under the playhead. */
export const openTimelineAsDesign = async (
  timeline: TimelineForDesign
): Promise<void> => {
  const { project, projectDir } = timeline;
  if (project.designId && openDesign(project.designId)) {
    return;
  }
  const position = outputToSource(project.edit.clips, timeline.playheadMs);
  // A freeze frame shows one moment for its whole length.
  const sourceMs = position
    ? (position.clip.freezeAtMs ?? position.sourceMs)
    : (project.edit.clips[0]?.sourceStart ?? 0);
  const dataUrl = await grabFrame(projectDir, project, sourceMs);
  const designId = await useGalleryStore
    .getState()
    .addThumbnail(dataUrl, project.name);
  await writeLink(designId, {
    projectId: project.id,
    projectDir,
    origin: "video",
  });
  timeline.setDesignId(designId);
  openDesign(designId);
};
