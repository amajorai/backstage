// Closing tabs without losing work. An image tab with unsaved changes asks
// first. A video saves itself: its last changes are written before the tab
// goes, and it asks only when they could not be written. The tab strip shows
// the question (`close-question.tsx`), so every way to close a tab can ask.

import { create } from "zustand";
import { useLiveHistoryIndexes } from "@/stores/editor-store-registry";
import {
  isTabDirty,
  type TabEntry,
  useTabsStore,
  type VideoTabEntry,
} from "@/stores/use-tabs-store";
import { openEditorFor } from "@/studio/lib/open-editors";
import { saveOpenEditor } from "@/studio/lib/save-open-editor";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";

export interface CloseQuestion {
  title: string;
  description: string;
  /** Keeps the tabs open. */
  keepLabel: string;
  /** Closes them and gives up what is unsaved. */
  discardLabel: string;
}

interface CloseQuestionState {
  /** Stays after the answer, for the closing animation. */
  question: CloseQuestion | null;
  open: boolean;
  onDiscard: () => void;
}

export const useCloseQuestion = create<CloseQuestionState>(() => ({
  question: null,
  open: false,
  onDiscard: () => undefined,
}));

const ask = (question: CloseQuestion, onDiscard: () => void): void => {
  useCloseQuestion.setState({ question, open: true, onDiscard });
};

/** Answers the question: the tabs stay open. */
export const keepTabsOpen = (): void => {
  useCloseQuestion.setState({ open: false, onDiscard: () => undefined });
};

/** Answers the question: the tabs close and the unsaved changes are lost. */
export const discardAndClose = (): void => {
  const { onDiscard } = useCloseQuestion.getState();
  keepTabsOpen();
  onDiscard();
};

const IMAGE_QUESTION: CloseQuestion = {
  title: "Unsaved Changes",
  description:
    "You have unsaved changes. Discard them and continue, or cancel to go back and save first.",
  keepLabel: "Cancel",
  discardLabel: "Discard",
};

interface UnsavedVideo {
  tab: VideoTabEntry;
  editor: VideoEditorStore;
  reason: string;
}

const LAST_STOP = /[.\s]+$/;

const videoQuestion = (
  videos: readonly UnsavedVideo[],
  imagesToo: boolean
): CloseQuestion => {
  const [first] = videos;
  const one = videos.length === 1;
  const it = one ? "it" : "them";
  return {
    title: one
      ? `"${first.tab.name}" Could Not Be Saved`
      : `${videos.length} Videos Could Not Be Saved`,
    description: [
      `${first.reason.replace(LAST_STOP, "")}.`,
      `Keep ${it} open to try again, or close ${it} and lose the last changes.`,
      ...(imagesToo ? ["Unsaved changes in open images are lost too."] : []),
    ].join(" "),
    keepLabel: "Keep Open",
    discardLabel: "Close Without Saving",
  };
};

/** Those of `tabs` that are still open, as they are now. */
const stillOpen = (tabs: readonly TabEntry[]): TabEntry[] => {
  const ids = new Set(tabs.map((tab) => tab.id));
  return useTabsStore.getState().tabs.filter((tab) => ids.has(tab.id));
};

const hasUnsavedImage = (tabs: readonly TabEntry[]): boolean => {
  const live = useLiveHistoryIndexes.getState();
  return tabs.some((tab) => isTabDirty(tab, live[tab.id]));
};

/** The open videos among `tabs` with a change that is not on disk. */
const dirtyVideos = (tabs: readonly TabEntry[]) =>
  tabs.flatMap((tab) => {
    const editor =
      tab.kind === "video" ? openEditorFor(tab.projectId) : undefined;
    return tab.kind === "video" && editor?.getState().dirty
      ? [{ tab, editor }]
      : [];
  });

const saveThenClose = async (
  tabs: readonly TabEntry[],
  close: () => void,
  saveLimitMs?: number
): Promise<void> => {
  const saved = await Promise.all(
    dirtyVideos(tabs).map(async ({ tab, editor }) => ({
      tab,
      editor,
      reason: await saveOpenEditor(editor, saveLimitMs),
    }))
  );
  const unsaved = saved.flatMap(({ reason, ...video }) =>
    reason === null ? [] : [{ ...video, reason }]
  );
  const imagesToo = hasUnsavedImage(stillOpen(tabs));
  if (unsaved.length > 0) {
    ask(videoQuestion(unsaved, imagesToo), () => {
      for (const { editor } of unsaved) {
        editor
          .getState()
          .dispose({ save: false })
          .catch(() => undefined);
      }
      close();
    });
  } else if (imagesToo) {
    ask(IMAGE_QUESTION, close);
  } else {
    close();
  }
};

const requestClose = async (
  tabs: readonly TabEntry[],
  close: () => void,
  saveLimitMs?: number
): Promise<void> => {
  if (dirtyVideos(tabs).length > 0) {
    await saveThenClose(tabs, close, saveLimitMs);
  } else if (hasUnsavedImage(tabs)) {
    ask(IMAGE_QUESTION, close);
  } else {
    close();
  }
};

/**
 * Closes a tab, or asks first when that would lose work. At once, unless a
 * video still has to be saved. Resolves when the tab closed or the question
 * is up; never rejects.
 */
export const requestCloseTab = async (
  tabId: string,
  saveLimitMs?: number
): Promise<void> => {
  const { closeTab, tabs } = useTabsStore.getState();
  await requestClose(
    tabs.filter((tab) => tab.id === tabId),
    () => closeTab(tabId),
    saveLimitMs
  );
};

/** Closes every tab but `tabId`, or asks first when that would lose work. */
export const requestCloseOtherTabs = async (
  tabId: string,
  saveLimitMs?: number
): Promise<void> => {
  const others = useTabsStore.getState().tabs.filter((tab) => tab.id !== tabId);
  await requestClose(
    others,
    () => {
      const { closeOtherTabs, closeTab, tabs } = useTabsStore.getState();
      if (tabs.length === stillOpen(others).length + 1) {
        closeOtherTabs(tabId);
        return;
      }
      // A tab that opened while a video was saved was never asked about.
      for (const tab of others) {
        closeTab(tab.id);
      }
    },
    saveLimitMs
  );
};
