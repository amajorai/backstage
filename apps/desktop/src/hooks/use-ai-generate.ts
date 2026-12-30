// Image generation: where it was opened from, and what it works on.
import { useCallback, useEffect, useState } from "react";
import type { EditorRightPanel } from "@/components/workspace/ImageTabPane";
import { peekEditorStore } from "@/stores/editor-store-registry";
import type { Layer } from "@/stores/use-editor-store";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { useNavigationStore } from "@/stores/use-navigation-store";
import { openSettings } from "@/stores/use-settings-dialog-store";
import { useTabsStore } from "@/stores/use-tabs-store";

async function saveAsImage(dataUrl: string): Promise<void> {
  const { addThumbnail } = useGalleryStore.getState();
  await addThumbnail(dataUrl, "AI Generated");
}

export type AiGenerate = ReturnType<typeof useAiGenerate>;

export function useAiGenerate() {
  const openPageTab = useTabsStore((s) => s.openPageTab);
  const [aiEditorLayers, setAiEditorLayers] = useState<Layer[] | null>(null);
  const [aiCanvasWidth, setAiCanvasWidth] = useState(1280);
  const [aiCanvasHeight, setAiCanvasHeight] = useState(720);
  const [aiGenerateSource, setAiGenerateSource] = useState<
    "editor" | "gallery" | "remix"
  >("editor");
  const [remixSourceUrl, setRemixSourceUrl] = useState<string | null>(null);
  const [remixTitle, setRemixTitle] = useState<string | null>(null);
  const [editorRightPanel, setEditorRightPanel] =
    useState<EditorRightPanel | null>(null);

  // Generate needs its source state primed, or the full page renders blank.
  const openFromGallery = useCallback(() => {
    setAiEditorLayers(null);
    setRemixSourceUrl(null);
    setRemixTitle(null);
    setAiGenerateSource("gallery");
    openPageTab("ai-generate");
  }, [openPageTab]);

  const { pendingPage, clearPending } = useNavigationStore();
  useEffect(() => {
    if (!pendingPage) {
      return;
    }
    if (pendingPage === "ai-generate") {
      openFromGallery();
    } else if (pendingPage === "settings") {
      // Settings is a dialog, not a page: an agent's "go to settings" opens it.
      openSettings();
    } else {
      openPageTab(pendingPage);
    }
    clearPending();
  }, [pendingPage, clearPending, openFromGallery, openPageTab]);

  const openFromEditor = (tabId: string) => {
    const store = peekEditorStore(tabId);
    if (!store) {
      return;
    }
    const { layers, canvasWidth, canvasHeight } = store.getState();
    setAiEditorLayers(layers);
    setAiCanvasWidth(canvasWidth);
    setAiCanvasHeight(canvasHeight);
    setAiGenerateSource("editor");
    setEditorRightPanel({ kind: "ai-generate", tabId });
  };

  const openFromRemix = (thumbnailUrl: string, title: string) => {
    setAiEditorLayers(null);
    setRemixSourceUrl(thumbnailUrl);
    setRemixTitle(title);
    setAiGenerateSource("remix");
    openPageTab("ai-generate");
  };

  const close = () => {
    setAiEditorLayers(null);
    if (aiGenerateSource === "editor") {
      setEditorRightPanel(null);
    } else if (aiGenerateSource === "remix") {
      setRemixSourceUrl(null);
      setRemixTitle(null);
      openPageTab("explore");
    } else {
      openPageTab("gallery");
    }
  };

  return {
    canvasHeight: aiCanvasHeight,
    canvasWidth: aiCanvasWidth,
    close,
    editorLayers: aiEditorLayers,
    openFromEditor,
    openFromGallery,
    openFromRemix,
    remixSourceUrl,
    remixTitle,
    rightPanel: editorRightPanel,
    saveAsImage,
  };
}
