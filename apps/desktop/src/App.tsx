import { Sidebar, SidebarContent, SidebarProvider } from "@repo/ui/sidebar";
import { TooltipProvider } from "@repo/ui/tooltip";
import {
  type CSSProperties,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";
import { AgentPermissionPrompt } from "@/components/AgentPermissionPrompt";
import { AutoRenameQueue } from "@/components/AutoRenameQueue";
import { BackgroundRemovalQueue } from "@/components/BackgroundRemovalQueue";
import { BottomToolbar } from "@/components/BottomToolbar";
import { CommandPalette } from "@/components/command-palette";
import { TabBar } from "@/components/editor/TabBar";
import { Gallery } from "@/components/Gallery";
import { NewProjectDialog } from "@/components/gallery/NewProjectDialog";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { NewFolderDialog } from "@/components/shared/NewFolderDialog";
import { Toaster } from "@/components/ui/toaster";
import { UpdateUnsavedDialog } from "@/components/update-unsaved-dialog";
import { VersionGateModal } from "@/components/VersionGateModal";
import {
  type EditorRightPanel,
  ImageTabPane,
} from "@/components/workspace/ImageTabPane";
import { PageFallback } from "@/components/workspace/PageFallback";
import {
  UNDER_HEADER_PAGES,
  Workspace,
  WorkspacePane,
} from "@/components/workspace/Workspace";
import { useAcpToolRunner } from "@/hooks/use-acp-tool-runner";
import { useAppUpdater } from "@/hooks/use-app-updater";
import { useDialogWindowDrag } from "@/hooks/use-dialog-window-drag";
import { useMountedImageTabs } from "@/hooks/use-mounted-image-tabs";
import { usePersistedViewMode } from "@/hooks/use-persisted-view-mode";
import { useWindowBounds } from "@/hooks/use-window-bounds";
import { setAxiomLoggingEnabled } from "@/lib/logger";
import { runMigrations } from "@/lib/migration";
import { initPostHog, trackPage } from "@/lib/posthog";
import { RELEASE_FEATURES } from "@/lib/release-features";
import * as sounds from "@/lib/sounds";
import { peekEditorStore } from "@/stores/editor-store-registry";
import { visibleTabIds } from "@/stores/tab-splits";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import type { Layer } from "@/stores/use-editor-store";
import { useFolderStore } from "@/stores/use-folder-store";
import {
  type ThumbnailItem,
  useGalleryStore,
} from "@/stores/use-gallery-store";
import { useLicenseStore } from "@/stores/use-license-store";
import { useNavigationStore } from "@/stores/use-navigation-store";
import { useSelectionStore } from "@/stores/use-selection-store";
import { openSettings } from "@/stores/use-settings-dialog-store";
import { type ProjectTabEntry, useTabsStore } from "@/stores/use-tabs-store";
import { toggleCaptureToolbar } from "@/studio/capture-bridge/capture-actions";
import { StudioHost } from "@/studio/StudioHost";
import { openRecorder } from "@/studio/stores/studio-ui-store";
import {
  importVideoFromDisk,
  openDesignAsVideo,
  type ProjectMode,
} from "@/studio/studio-actions";

// Pages and heavy dialogs load on first use so startup only parses the
// gallery shell. Each one pulls large dependencies (Konva, recharts, the
// Gemini SDK, the chat renderer) that most sessions never touch.
const AiProjectPage = lazy(() =>
  import("@/components/AiProjectPage").then((m) => ({
    default: m.AiProjectPage,
  }))
);
const AiProjectsGallery = lazy(() =>
  import("@/components/AiProjectsGallery").then((m) => ({
    default: m.AiProjectsGallery,
  }))
);
const ArchivePage = lazy(() =>
  import("@/components/ArchivePage").then((m) => ({ default: m.ArchivePage }))
);
const ExplorePage = lazy(() =>
  import("@/components/ExplorePage").then((m) => ({ default: m.ExplorePage }))
);
const ExportDialog = lazy(() =>
  import("@/components/ExportDialog").then((m) => ({ default: m.ExportDialog }))
);
const GeminiImagePage = lazy(() =>
  import("@/components/GeminiImagePage").then((m) => ({
    default: m.GeminiImagePage,
  }))
);
const LicenseActivation = lazy(() =>
  import("@/components/LicenseActivation").then((m) => ({
    default: m.LicenseActivation,
  }))
);
const MyChannelPage = lazy(() =>
  import("@/components/MyChannelPage").then((m) => ({
    default: m.MyChannelPage,
  }))
);
const OnboardingPage = lazy(() =>
  import("@/components/OnboardingPage").then((m) => ({
    default: m.OnboardingPage,
  }))
);
const TrashPage = lazy(() =>
  import("@/components/TrashPage").then((m) => ({ default: m.TrashPage }))
);
const VideoExtractor = lazy(() =>
  import("@/components/video-extractor").then((m) => ({
    default: m.VideoExtractor,
  }))
);
const VideoTabPane = lazy(() =>
  import("@/studio/components/VideoTabs").then((m) => ({
    default: m.VideoTabPane,
  }))
);
const ChatPanel = lazy(() =>
  import("@/components/GlobalChat").then((m) => ({ default: m.ChatPanel }))
);

export type ViewMode = "3" | "4" | "5" | "row";
export type Page =
  | "gallery"
  | "ai-generate"
  | "ai-projects"
  | "trash"
  | "settings"
  | "explore"
  | "my-channel"
  | "archive";

function UpdateChecker() {
  useAppUpdater();
  return <UpdateUnsavedDialog />;
}

function WindowBoundsManager() {
  useWindowBounds();
  return null;
}

function DialogWindowDrag() {
  useDialogWindowDrag();
  return null;
}

export default function App() {
  const [viewMode, setViewMode] = usePersistedViewMode(
    "view-mode:gallery",
    "4"
  );
  const [commandOpen, setCommandOpen] = useState(false);
  const [showExtractor, setShowExtractor] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [exportingThumbnail, setExportingThumbnail] =
    useState<ThumbnailItem | null>(null);
  // The image tab whose live editor the single export reads, if any
  const [exportingFromTabId, setExportingFromTabId] = useState<string | null>(
    null
  );
  const [exportingThumbnails, setExportingThumbnails] = useState<
    ThumbnailItem[]
  >([]);
  const [aiEditorLayers, setAiEditorLayers] = useState<Layer[] | null>(null);
  const [aiCanvasWidth, setAiCanvasWidth] = useState(1280);
  const [aiCanvasHeight, setAiCanvasHeight] = useState(720);
  const [aiGenerateSource, setAiGenerateSource] = useState<
    "editor" | "gallery" | "remix"
  >("editor");
  const [remixSourceUrl, setRemixSourceUrl] = useState<string | null>(null);
  const [remixTitle, setRemixTitle] = useState<string | null>(null);
  const [openAiProjectId, setOpenAiProjectId] = useState<string | null>(null);
  const [editorRightPanel, setEditorRightPanel] =
    useState<EditorRightPanel | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  // The chat panel (markdown, syntax highlighting, diff viewer) is only
  // downloaded the first time the assistant is opened, then stays mounted.
  const [chatEverOpened, setChatEverOpened] = useState(false);
  if (chatOpen && !chatEverOpened) {
    setChatEverOpened(true);
  }

  const saveProject = useGalleryStore((s) => s.saveProject);
  const thumbnails = useGalleryStore((s) => s.thumbnails);
  const isGalleryLoaded = useGalleryStore((s) => s.isLoaded);

  const tabs = useTabsStore((s) => s.tabs);
  const splits = useTabsStore((s) => s.splits);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  const openTab = useTabsStore((s) => s.openTab);
  const openPageTab = useTabsStore((s) => s.openPageTab);

  // The tab strip is the single source of truth for what's on screen: the
  // active tab, or every tab of its split. Each tab on screen gets a pane in
  // the workspace below.
  const activeTab = tabs.find((t) => t.id === activeTabId);
  const shownTabIds = visibleTabIds(splits, activeTabId);
  const page: Page = activeTab?.kind === "page" ? activeTab.page : "gallery";

  // One editor per image tab, kept mounted while its tab is open; two images
  // in one split are two editors side by side
  const imageTabs = tabs.filter(
    (t): t is ProjectTabEntry => t.kind === "project"
  );
  const mountedImageTabs = useMountedImageTabs(
    imageTabs.map((t) => t.id),
    shownTabIds
  );

  // The gallery never unmounts, so its scroll position and selection survive
  // every tab change; without a Home tab on screen its pane is hidden.
  const galleryTab = tabs.find(
    (t) => t.kind === "page" && t.page === "gallery"
  );
  const showGallery = galleryTab ? shownTabIds.includes(galleryTab.id) : false;

  // Latches true once the app first renders its main UI. The full-screen loader
  // is only for the initial load; an in-flight `isValidating` from an
  // interactive license activation must NOT tear the tree down and remount it
  // (that re-runs window-bounds restore, which un-maximizes the window).
  const hasPassedInitialLoadRef = useRef(false);

  const {
    isValidated,
    isValidating,
    loadStoredLicense,
    gateOpen: licenseGateOpen,
    openLicenseGate,
    closeLicenseGate,
  } = useLicenseStore();
  const {
    loadSettings,
    isInitialLoadDone,
    analyticsEnabled,
    loggingEnabled,
    onboardingCompleted,
    setOnboardingCompleted,
  } = useAppSettingsStore();

  useEffect(() => {
    // App-data migration must finish first — it moves files from the old
    // `pub.youtube.desktop` appdata dir to the current one. Reading the
    // license/settings before it completes can show a freshly-installed user
    // as unlicensed on upgrade from the rebranded build.
    (async () => {
      try {
        await runMigrations();
      } catch {
        // best-effort migration; still load license/settings
      }
      loadStoredLicense();
      loadSettings();
    })();
  }, [loadStoredLicense, loadSettings]);

  useEffect(() => {
    if (!isInitialLoadDone) {
      return;
    }
    initPostHog(analyticsEnabled);
    setAxiomLoggingEnabled(loggingEnabled);
  }, [isInitialLoadDone, analyticsEnabled, loggingEnabled]);

  useEffect(() => {
    trackPage(page);
  }, [page]);

  // Restore persisted tabs once gallery and settings are ready
  useEffect(() => {
    if (!(isInitialLoadDone && isGalleryLoaded)) {
      return;
    }
    void useTabsStore.getState().restorePersistedTabs();
  }, [isInitialLoadDone, isGalleryLoaded]);

  // Once the license activates while the activation page is open, close it;
  // closing reopens the export dialog the user came from, now unwatermarked.
  useEffect(() => {
    if (!(isValidated && licenseGateOpen)) {
      return;
    }
    closeLicenseGate();
  }, [isValidated, licenseGateOpen, closeLicenseGate]);

  // ACP tool runner: handle tool calls from AI agents
  useAcpToolRunner();

  const { pendingPage, clearPending } = useNavigationStore();
  useEffect(() => {
    if (!pendingPage) {
      return;
    }
    if (pendingPage === "ai-generate") {
      // Generate needs its source state primed or the full-page block renders
      // blank; mirror handleOpenAiGenerateFromGallery here.
      setAiEditorLayers(null);
      setRemixSourceUrl(null);
      setRemixTitle(null);
      setAiGenerateSource("gallery");
      openPageTab("ai-generate");
    } else if (pendingPage === "settings") {
      // Settings is a dialog, not a page: an agent's "go to settings" opens it.
      openSettings();
    } else {
      openPageTab(pendingPage);
    }
    clearPending();
  }, [pendingPage, clearPending, openPageTab]);

  const showInitialLoading =
    !isInitialLoadDone || (isValidating && !isValidated);
  if (showInitialLoading && !hasPassedInitialLoadRef.current) {
    return (
      // Settings and the license usually load in a few frames; the spinner
      // only fades in if they take longer, so normal launches show no flash.
      <PageFallback screen />
    );
  }
  hasPassedInitialLoadRef.current = true;

  if (!onboardingCompleted) {
    return (
      <Suspense fallback={<PageFallback screen />}>
        <OnboardingPage onComplete={() => setOnboardingCompleted(true)} />
      </Suspense>
    );
  }

  // Export is free for everyone: the dialog opens straight away, and without
  // a license the files carry the watermark.
  // `fromTabId` is the image tab that asked, so the export uses its live
  // (maybe unsaved) work instead of what is on disk.
  const requestExportThumbnail = (
    thumbnail: ThumbnailItem,
    fromTabId: string | null = null
  ) => {
    setExportingFromTabId(fromTabId);
    setExportingThumbnail(thumbnail);
  };

  const requestExportThumbnails = (items: ThumbnailItem[]) => {
    setExportingThumbnails(items);
  };

  // "Remove watermark" in the export dialog: show the activation page, then
  // reopen the same export, activated or not.
  const removeWatermarkFromExport = () => {
    const single = exportingThumbnail;
    const fromTabId = exportingFromTabId;
    const multi = exportingThumbnails;
    setExportingThumbnail(null);
    setExportingFromTabId(null);
    setExportingThumbnails([]);
    openLicenseGate(() => {
      if (single) {
        requestExportThumbnail(single, fromTabId);
      } else if (multi.length > 0) {
        requestExportThumbnails(multi);
      }
    });
  };

  const handleExportSelected = () => {
    const { selectedIds } = useSelectionStore.getState();
    const { thumbnails: allThumbnails } = useGalleryStore.getState();
    const selected = allThumbnails.filter((t) => selectedIds.has(t.id));
    if (selected.length === 1) {
      requestExportThumbnail(selected[0]);
    } else if (selected.length > 1) {
      requestExportThumbnails(selected);
    }
  };

  const handleEditThumbnail = (thumbnail: ThumbnailItem) => {
    openTab(thumbnail);
  };

  const handleOpenAiGenerate = (tabId: string) => {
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

  const handleOpenAiGenerateFromGallery = () => {
    setAiEditorLayers(null);
    setRemixSourceUrl(null);
    setRemixTitle(null);
    setAiGenerateSource("gallery");
    openPageTab("ai-generate");
  };

  const handleRemix = (thumbnailUrl: string, title: string) => {
    setAiEditorLayers(null);
    setRemixSourceUrl(thumbnailUrl);
    setRemixTitle(title);
    setAiGenerateSource("remix");
    openPageTab("ai-generate");
  };

  const handleCloseAiGenerate = () => {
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

  // Single entry point for "navigate to a page" used by the tab strip's + menu
  // and the command palette. Generate is special-cased so its source state is
  // primed before the page tab opens.
  const goToPage = (p: Page) => {
    if (p === "ai-generate") {
      handleOpenAiGenerateFromGallery();
    } else if (p === "settings") {
      openSettings();
    } else {
      openPageTab(p);
    }
  };

  const handleCreateProject = async (
    width: number,
    height: number,
    name: string,
    mode: ProjectMode = "image"
  ) => {
    const bgLayer: any = {
      id: crypto.randomUUID(),
      type: "shape",
      shapeType: "rect",
      name: "Background Layer",
      locked: true,
      visible: true,
      x: 0,
      y: 0,
      width,
      height,
      fill: "#ffffff",
      stroke: "",
      strokeWidth: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      cornerRadius: 0,
    };

    const previewDataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAA1JREFUGFdj+P///38ACfsD/QVkeKcAAAAASUVORK5CYII=";

    const id = await saveProject(
      null,
      name,
      previewDataUrl,
      [bgLayer],
      width,
      height
    );

    // A video project is a design that opens on the timeline. Without the
    // video tools yet it opens as an image; its Timeline switch works later.
    const design = { designId: id, name, width, height };
    if (
      mode === "timeline" &&
      (await openDesignAsVideo({ ...design, pages: [{ layers: [bgLayer] }] }))
    ) {
      return;
    }

    const newThumbnail = useGalleryStore
      .getState()
      .thumbnails.find((t) => t.id === id);
    if (newThumbnail) {
      handleEditThumbnail(newThumbnail);
    }
  };

  const handleSaveAiImage = async (dataUrl: string) => {
    const { addThumbnail } = useGalleryStore.getState();
    await addThumbnail(dataUrl, "AI Generated");
  };

  // No centre card: pages sit straight on the app floor.
  const contentClass = "bs-stage";
  const contentClassWithBottom = contentClass;

  const editorAi = {
    canvasWidth: aiCanvasWidth,
    canvasHeight: aiCanvasHeight,
    editorLayers: aiEditorLayers,
    onClose: handleCloseAiGenerate,
    onSaveAsImage: handleSaveAiImage,
  };

  // What a page tab shows. Home is not here: the gallery has its own pane
  // that never unmounts. Settings is not here either: it is a dialog.
  const renderPage = (p: Page): ReactNode => {
    switch (p) {
      case "ai-generate":
        return (
          <GeminiImagePage
            canvasHeight={aiCanvasHeight}
            canvasWidth={aiCanvasWidth}
            editorLayers={null}
            fullPage
            onClose={handleCloseAiGenerate}
            onSaveAsImage={handleSaveAiImage}
            onSaveAsLayer={undefined}
            onSettings={() => openSettings("ai")}
            remixSourceUrl={remixSourceUrl ?? undefined}
            remixTitle={remixTitle ?? undefined}
          />
        );
      case "ai-projects":
        return (
          <div
            className={contentClassWithBottom}
            data-dialog-container="active"
          >
            {openAiProjectId ? (
              <AiProjectPage
                onClose={() => setOpenAiProjectId(null)}
                onSettings={() => openSettings("ai")}
                projectId={openAiProjectId}
              />
            ) : (
              <AiProjectsGallery
                onOpenProject={(id) => setOpenAiProjectId(id)}
              />
            )}
          </div>
        );
      case "explore":
        return (
          <ExplorePage
            onClose={() => openPageTab("gallery")}
            onRemix={handleRemix}
            onSettings={() => openSettings("discovery")}
          />
        );
      case "my-channel":
        return (
          <MyChannelPage
            onClose={() => openPageTab("gallery")}
            onRemix={handleRemix}
            onSettings={() => openSettings("discovery")}
          />
        );
      case "trash":
        return <TrashPage onClose={() => openPageTab("gallery")} />;
      case "archive":
        return <ArchivePage onClose={() => openPageTab("gallery")} />;
      default:
        return null;
    }
  };

  return (
    <TooltipProvider>
      <SidebarProvider
        className="h-screen min-h-0 bg-(--bs-floor)"
        defaultOpen={false}
        // Without the assistant the panel has nothing to show, so the
        // sidebar's own Ctrl+B shortcut must not open an empty one.
        onOpenChange={RELEASE_FEATURES.assistant ? setChatOpen : undefined}
        open={chatOpen}
        style={{ "--sidebar-width": "29rem" } as CSSProperties}
      >
        <div className="relative flex h-screen min-w-0 flex-1 flex-col bg-(--bs-floor)">
          {/* The header floats: pages scroll under it and fade out there. */}
          <div aria-hidden="true" className="bs-header-veil" />
          {/* The assistant launcher lives in the title bar. It used to be a
            floating button that sat on top of thumbnails and the editor's
            properties panel. */}
          <TabBar
            assistant={
              RELEASE_FEATURES.assistant
                ? {
                    open: chatOpen,
                    onToggle: () => setChatOpen((open) => !open),
                  }
                : undefined
            }
            onPageChange={goToPage}
          />

          {/* Main content — shrinks when the chat panel is open. One pane per
            tab on screen; a split shows several side by side. */}
          <Workspace>
            {/* Gallery — always mounted so scroll/state survives navigation */}
            <WorkspacePane tabId={galleryTab?.id} underHeader>
              <div
                className={contentClass}
                data-dialog-container={showGallery ? "active" : undefined}
              >
                <Gallery
                  onAddVideoClick={() => setShowExtractor(true)}
                  onExportClick={requestExportThumbnail}
                  onNewFolderClick={() => setNewFolderOpen(true)}
                  onNewProjectClick={() => setNewProjectOpen(true)}
                  onThumbnailClick={handleEditThumbnail}
                  viewMode={viewMode}
                />
              </div>
              {showGallery && (
                <div className="bs-island-dock absolute inset-x-0 bottom-0 z-20 px-3 pb-3">
                  <BottomToolbar
                    onAddVideoClick={() => setShowExtractor(true)}
                    onArchiveClick={() => openPageTab("archive")}
                    onExportSelected={handleExportSelected}
                    onNewFolderClick={() => setNewFolderOpen(true)}
                    onNewProjectClick={() => setNewProjectOpen(true)}
                    onSettingsClick={() => openSettings()}
                    onTrashClick={() => openPageTab("trash")}
                    onViewModeChange={setViewMode}
                    viewMode={viewMode}
                  />
                </div>
              )}
            </WorkspacePane>

            {/* Image editors: one per image tab, each stays mounted while
              its tab is open; right panel for AI generate */}
            {imageTabs.map((tab) => {
              const thumbnail = thumbnails.find(
                (t) => t.id === tab.thumbnailId
              );
              return thumbnail && mountedImageTabs.has(tab.id) ? (
                <ImageTabPane
                  ai={editorAi}
                  key={tab.id}
                  onAiGenerate={handleOpenAiGenerate}
                  onClose={() => openPageTab("gallery")}
                  onExport={requestExportThumbnail}
                  rightPanel={
                    editorRightPanel?.tabId === tab.id
                      ? editorRightPanel.kind
                      : null
                  }
                  tab={tab}
                  thumbnail={thumbnail}
                  visible={shownTabIds.includes(tab.id)}
                />
              ) : null;
            })}

            {/* Video editors: each stays mounted while its tab is open */}
            {tabs.map((tab) =>
              tab.kind === "video" ? (
                <WorkspacePane key={tab.id} tabId={tab.id}>
                  <Suspense
                    fallback={
                      shownTabIds.includes(tab.id) ? <PageFallback /> : null
                    }
                  >
                    <VideoTabPane
                      isActive={tab.id === activeTabId}
                      isVisible={shownTabIds.includes(tab.id)}
                      tab={tab}
                    />
                  </Suspense>
                </WorkspacePane>
              ) : null
            )}

            {/* Every other page loads when its tab comes on screen */}
            {tabs.map((tab) =>
              tab.kind === "page" &&
              tab.page !== "gallery" &&
              shownTabIds.includes(tab.id) ? (
                <WorkspacePane
                  key={tab.id}
                  tabId={tab.id}
                  underHeader={UNDER_HEADER_PAGES.has(tab.page)}
                >
                  <Suspense fallback={<PageFallback />}>
                    {renderPage(tab.page)}
                  </Suspense>
                </WorkspacePane>
              ) : null
            )}
          </Workspace>

          <Suspense fallback={null}>
            {showExtractor && (
              <VideoExtractor onClose={() => setShowExtractor(false)} />
            )}
            {exportingThumbnail && (
              <ExportDialog
                liveEditor={
                  exportingFromTabId
                    ? peekEditorStore(exportingFromTabId)
                    : undefined
                }
                onClose={() => {
                  setExportingThumbnail(null);
                  setExportingFromTabId(null);
                }}
                onRemoveWatermark={removeWatermarkFromExport}
                thumbnail={exportingThumbnail}
              />
            )}
            {exportingThumbnails.length > 0 && (
              <ExportDialog
                onClose={() => setExportingThumbnails([])}
                onRemoveWatermark={removeWatermarkFromExport}
                thumbnails={exportingThumbnails}
              />
            )}
            {licenseGateOpen && !isValidated && (
              <div className="fixed inset-0 z-[1100]">
                <LicenseActivation onBack={closeLicenseGate} />
              </div>
            )}
          </Suspense>
          <NewProjectDialog
            onCreate={handleCreateProject}
            onOpenChange={setNewProjectOpen}
            open={newProjectOpen}
          />
          <NewFolderDialog
            onCreate={(name, color) =>
              useFolderStore.getState().createFolder(name, color)
            }
            onOpenChange={(open) => {
              open ? sounds.dialogOpen() : sounds.dialogClose();
              setNewFolderOpen(open);
            }}
            open={newFolderOpen}
            title="New Folder"
          />
          <SettingsDialog />
          <CommandPalette
            onAddVideo={() => setShowExtractor(true)}
            onAiGenerate={handleOpenAiGenerateFromGallery}
            onCaptureToolbar={toggleCaptureToolbar}
            onImportVideo={() => {
              importVideoFromDisk().catch(() => undefined);
            }}
            onNewFolder={() => setNewFolderOpen(true)}
            onNewProject={() => setNewProjectOpen(true)}
            onNewRecording={openRecorder}
            onOpenChange={setCommandOpen}
            onPageChange={goToPage}
            open={commandOpen}
          />
          <Toaster />
          <BackgroundRemovalQueue />
          <AutoRenameQueue />
          <UpdateChecker />
          <VersionGateModal />
          <WindowBoundsManager />
          <DialogWindowDrag />
          <AgentPermissionPrompt />
          <StudioHost />
        </div>
        {RELEASE_FEATURES.assistant && (
          <Sidebar
            className="border-l opacity-100 transition-[right,width,opacity] duration-200 ease-out group-data-[collapsible=offcanvas]:opacity-0"
            collapsible="offcanvas"
            side="right"
          >
            <SidebarContent className="gap-0 overflow-hidden p-0">
              {chatEverOpened && (
                <Suspense fallback={<PageFallback bare />}>
                  <ChatPanel onClose={() => setChatOpen(false)} />
                </Suspense>
              )}
            </SidebarContent>
          </Sidebar>
        )}
      </SidebarProvider>
    </TooltipProvider>
  );
}
