// The project an image tab has open: loading it, its name, and saving it.
import { toast } from "@yusufceng1z/ding-react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useCrashRecovery } from "@/components/editor/image-editor/use-crash-recovery";
import type { Size } from "@/lib/export-options";
import { loadEditorProject } from "@/lib/load-editor-project";
import { deleteRecovery } from "@/lib/revision-storage";
import { useProjectSaver } from "@/lib/updates/unsaved-work";
import {
  useEditorStore,
  useEditorStoreApi,
} from "@/stores/editor-store-context";
import {
  applyEditorSnapshot,
  holdsProject,
  isEditorStoreLoaded,
  markEditorStoreLoaded,
  setHoldsProject,
} from "@/stores/editor-store-registry";
import type { EditorSnapshot } from "@/stores/use-editor-store";
import {
  type Layer as GalleryLayer,
  type ThumbnailItem,
  useGalleryStore,
} from "@/stores/use-gallery-store";
import { useRevisionStore } from "@/stores/use-revision-store";
import { useTabsStore } from "@/stores/use-tabs-store";
import { runModeSwitch } from "@/studio/studio-actions";

interface EditorDocumentOptions {
  /** Draws the open page as a picture. */
  exportRef: RefObject<(() => string) | null>;
  snapshot: EditorSnapshot | null;
  tabId: string;
  thumbnail: ThumbnailItem;
}

export function useEditorDocument({
  exportRef,
  snapshot,
  tabId,
  thumbnail,
}: EditorDocumentOptions) {
  const editorStore = useEditorStoreApi();
  const width = useEditorStore((s) => s.canvasWidth);
  const height = useEditorStore((s) => s.canvasHeight);
  const historyIndex = useEditorStore((s) => s.historyIndex);
  const saveProject = useGalleryStore((s) => s.saveProject);
  const updateThumbnailName = useGalleryStore((s) => s.updateThumbnailName);
  const createRevision = useRevisionStore((s) => s.createRevision);
  const [projectId, setProjectId] = useState(thumbnail.id);
  // Always the library's: a name can also be given there, or by AI
  const name = useGalleryStore(
    (s) => s.thumbnails.find((t) => t.id === projectId)?.name ?? thumbnail.name
  );
  const [savedHistoryIndex, setSavedHistoryIndex] = useState(-1);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const recovery = useCrashRecovery(projectId, savedHistoryIndex);

  /** `index` is the history index of the work that is on disk. */
  const markSaved = useCallback(
    (index: number) => {
      setSavedHistoryIndex(index);
      useTabsStore.getState().markTabSaved(tabId, index);
    },
    [tabId]
  );

  useEffect(() => {
    useTabsStore.getState().updateTabName(tabId, name);
  }, [name, tabId]);

  // Once: every image tab has an editor of its own
  const isOpened = useRef(false);
  useEffect(() => {
    if (isOpened.current) {
      return;
    }
    isOpened.current = true;

    // The tab's store outlives this component. When it already holds the
    // tab's work (the editor was remounted), keep that work as it is. A
    // project that could not be read before gets another try.
    if (isEditorStoreLoaded(tabId) && holdsProject(editorStore)) {
      const tab = useTabsStore.getState().tabs.find((t) => t.id === tabId);
      if (tab?.kind === "project") {
        setSavedHistoryIndex(tab.savedHistoryIndex);
      }
      setIsLoading(false);
      return;
    }
    markEditorStoreLoaded(tabId);
    if (snapshot) {
      applyEditorSnapshot(editorStore, snapshot);
      setSavedHistoryIndex(snapshot.savedHistoryIndex);
      setIsLoading(false);
      return;
    }
    loadEditorProject(editorStore, thumbnail)
      .then(() => markSaved(editorStore.getState().historyIndex))
      .catch((error) => {
        console.error("[ImageEditor] Failed to load project:", error);
        toast.error("This project could not be opened", {
          description:
            "Its file cannot be read. Saving is off, so the file stays as it is. An earlier version may be in Revisions.",
        });
      })
      .then(() => recovery.check(thumbnail))
      .catch((error) =>
        console.error("[ImageEditor] Failed to look for unsaved work:", error)
      )
      .finally(() => setIsLoading(false));
  }, [editorStore, markSaved, recovery.check, snapshot, tabId, thumbnail]);

  /** Writes the project to disk and returns its id. */
  const write = useCallback(
    (id: string | null, projectName: string, preview: string) => {
      const { canvasHeight, canvasWidth, layers, pages, userGuides } =
        editorStore.getState();
      return saveProject(
        id,
        projectName,
        preview,
        layers as unknown as GalleryLayer[],
        canvasWidth,
        canvasHeight,
        { pages, userGuides }
      );
    },
    [editorStore, saveProject]
  );

  // `notifyFailure` off for the save before an update restart: the update
  // flow says "Not restarted" itself, one message instead of two.
  const saveNow = useCallback(
    async (notifyFailure: boolean, announce = true): Promise<boolean> => {
      if (!exportRef.current || isSaving || isLoading) {
        return false;
      }
      // The canvas is empty because the project could not be read
      if (!holdsProject(editorStore)) {
        if (notifyFailure) {
          toast.error("Not saved: the project could not be opened", {
            description:
              "Saving would replace it with this canvas. Use Save as new to keep what is on the canvas.",
          });
        }
        return false;
      }
      setIsSaving(true);
      try {
        // An edit made while the file is written is not in the file
        const written = editorStore.getState();
        const savedId = await write(projectId, name, exportRef.current());
        if (announce) {
          toast.success("Project saved");
        }
        markSaved(written.historyIndex);
        await createRevision(savedId, written);
        if (editorStore.getState().historyIndex === written.historyIndex) {
          await deleteRecovery(savedId);
        }
        return true;
      } catch (error) {
        console.error("Save failed:", error);
        if (notifyFailure) {
          toast.error("Failed to save");
        }
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [
      createRevision,
      editorStore,
      exportRef,
      isLoading,
      isSaving,
      markSaved,
      name,
      projectId,
      write,
    ]
  );

  const saveForUpdate = useCallback(() => saveNow(false), [saveNow]);
  // Only once the project is loaded: before that this editor holds an
  // empty canvas, and saving it would write that over the project.
  useProjectSaver(tabId, isLoading ? null : saveForUpdate);

  const saveAsNew = async () => {
    if (!exportRef.current || isLoading) {
      return;
    }
    const copyName = `${name} (Copy)`;
    const { historyIndex: writtenIndex } = editorStore.getState();
    try {
      const copyId = await write(null, copyName, exportRef.current());
      // From here on the tab is the copy's: what it saves, and what it
      // opens again after a close or a restart
      useTabsStore.getState().moveTabToProject(tabId, copyId, copyName);
      setHoldsProject(editorStore, true);
      setProjectId(copyId);
      markSaved(writtenIndex);
      toast.success("Saved as new project");
    } catch (error) {
      console.error("Save as new failed:", error);
      toast.error("Failed to save");
    }
  };

  // Image | Timeline: save quietly, then open the same project on the
  // timeline (its pages become the video, see studio/lib/design-timeline).
  const openTimeline = () =>
    runModeSwitch(
      "timeline",
      async () => {
        if (!(await saveNow(false, false))) {
          throw new Error("Save the design first, then switch again.");
        }
        const state = editorStore.getState();
        const { openDesignOnTimeline } = await import(
          "@/studio/lib/design-timeline"
        );
        await openDesignOnTimeline({
          designId: projectId,
          name,
          pages: state.pages.map((page, index) =>
            index === state.activePageIndex
              ? { ...page, layers: state.layers }
              : page
          ),
          width: state.canvasWidth,
          height: state.canvasHeight,
        });
      },
      true
    );

  const rename = useCallback(
    (newName: string) => {
      updateThumbnailName(projectId, newName);
    },
    [projectId, updateThumbnailName]
  );

  return {
    canvasSize: useMemo<Size>(() => ({ width, height }), [width, height]),
    hasUnsavedChanges: historyIndex !== savedHistoryIndex,
    isLoading,
    isSaving,
    name,
    openTimeline,
    projectId,
    recovery,
    rename,
    save: () => saveNow(true),
    saveAsNew,
  };
}
