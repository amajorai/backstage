// Pure helpers of the tab strip: building tab entries, writing them to the
// settings store and reading them back. No store, no Tauri, so they are
// unit-tested (`__tests__/tab-descriptors.test.ts`).

import type {
  PageId,
  PageTabEntry,
  ProjectTabEntry,
  TabEntry,
  VideoTabEntry,
} from "@/stores/use-tabs-store";

/** How a tab is written to disk. */
export type PersistedTabDescriptor =
  | { kind: "page"; page: PageId }
  | { kind: "project"; thumbnailId: string }
  | { kind: "video"; projectId: string; projectDir: string; name: string };

/** What opens a recording in a video tab. */
export interface VideoTabTarget {
  projectId: string;
  /** Absolute path of the project folder. */
  projectDir: string;
  name: string;
}

export const makeProjectTab = (
  id: string,
  thumbnailId: string,
  name: string
): ProjectTabEntry => ({
  kind: "project",
  id,
  thumbnailId,
  name,
  snapshot: null,
  savedHistoryIndex: -1,
});

export const makePageTab = (id: string, page: PageId): PageTabEntry => ({
  kind: "page",
  id,
  page,
});

export const makeVideoTab = (
  id: string,
  target: VideoTabTarget
): VideoTabEntry => ({
  kind: "video",
  id,
  projectId: target.projectId,
  projectDir: target.projectDir,
  name: target.name,
});

/** The open video tab of a recording, if there is one. */
export const findVideoTab = (
  tabs: readonly TabEntry[],
  projectId: string
): VideoTabEntry | undefined =>
  tabs.find(
    (tab): tab is VideoTabEntry =>
      tab.kind === "video" && tab.projectId === projectId
  );

/** Label shown on a tab and in "Reopen closed tab". */
export const tabLabel = (
  tab: TabEntry,
  pageLabels: Record<PageId, string>
): string => (tab.kind === "page" ? pageLabels[tab.page] : tab.name);

export const describeTab = (tab: TabEntry): PersistedTabDescriptor => {
  if (tab.kind === "project") {
    return { kind: "project", thumbnailId: tab.thumbnailId };
  }
  if (tab.kind === "video") {
    return {
      kind: "video",
      projectId: tab.projectId,
      projectDir: tab.projectDir,
      name: tab.name,
    };
  }
  return { kind: "page", page: tab.page };
};

export interface RestoreTabsContext {
  /** Name of an image project, or undefined when it no longer exists. */
  thumbnailName: (thumbnailId: string) => string | undefined;
  /** False for a recording that is in the trash or gone; default keeps all. */
  hasRecording?: (projectId: string) => boolean;
  createId: () => string;
}

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

const restoreProject = (
  thumbnailId: unknown,
  context: RestoreTabsContext
): TabEntry | null => {
  if (!isNonEmptyString(thumbnailId)) {
    return null;
  }
  const name = context.thumbnailName(thumbnailId);
  return name === undefined
    ? null
    : makeProjectTab(context.createId(), thumbnailId, name);
};

const restoreVideo = (
  descriptor: Record<string, unknown>,
  context: RestoreTabsContext
): TabEntry | null => {
  const { projectId, projectDir, name } = descriptor;
  if (!(isNonEmptyString(projectId) && isNonEmptyString(projectDir))) {
    return null;
  }
  if (context.hasRecording && !context.hasRecording(projectId)) {
    return null;
  }
  return makeVideoTab(context.createId(), {
    projectId,
    projectDir,
    name: isNonEmptyString(name) ? name : "Recording",
  });
};

const restoreOne = (
  item: unknown,
  context: RestoreTabsContext
): TabEntry | null => {
  // Back-compat: the legacy format persisted bare thumbnailId strings.
  if (typeof item === "string") {
    return restoreProject(item, context);
  }
  if (!item || typeof item !== "object" || !("kind" in item)) {
    return null;
  }
  const descriptor = item as Record<string, unknown>;
  switch (descriptor.kind) {
    case "project":
      return restoreProject(descriptor.thumbnailId, context);
    case "page":
      // Settings was a page tab up to 2.0.5 and is a dialog now: a tab
      // written back then is not restored.
      return isNonEmptyString(descriptor.page) && descriptor.page !== "settings"
        ? makePageTab(context.createId(), descriptor.page as PageId)
        : null;
    case "video":
      return restoreVideo(descriptor, context);
    default:
      return null;
  }
};

/**
 * One entry per written tab, in the written order: the restored tab, or null
 * where it was skipped. Unknown, damaged and stale entries (deleted image
 * projects, trashed recordings) are skipped; the same recording is never
 * restored twice. Split layouts are written by tab position, so they need
 * the gaps kept.
 */
export const restoreTabSlots = (
  raw: unknown,
  context: RestoreTabsContext
): (TabEntry | null)[] => {
  if (!Array.isArray(raw)) {
    return [];
  }
  const restored: TabEntry[] = [];
  return raw.map((item) => {
    const tab = restoreOne(item, context);
    if (!tab) {
      return null;
    }
    if (tab.kind === "video" && findVideoTab(restored, tab.projectId)) {
      return null;
    }
    restored.push(tab);
    return tab;
  });
};

/** Tabs from what `describeTab` wrote, without the skipped ones. */
export const restoreTabs = (
  raw: unknown,
  context: RestoreTabsContext
): TabEntry[] =>
  restoreTabSlots(raw, context).filter((tab): tab is TabEntry => tab !== null);
