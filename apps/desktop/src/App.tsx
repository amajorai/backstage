import { Sidebar, SidebarContent, SidebarProvider } from "@repo/ui/sidebar";
import { TooltipProvider } from "@repo/ui/tooltip";
import { type CSSProperties, lazy, Suspense, useRef, useState } from "react";
import { AutoRenameQueue } from "@/components/AutoRenameQueue";
import { AgentPermissionPrompt } from "@/components/agent-permission-prompt";
import { BackgroundRemovalQueue } from "@/components/BackgroundRemovalQueue";
import { BottomToolbar } from "@/components/BottomToolbar";
import { CommandPaletteShortcut } from "@/components/command-palette/palette-shortcut";
import { TabBar } from "@/components/editor/TabBar";
import { Gallery } from "@/components/Gallery";
import { QuitQuestionDialog } from "@/components/quit-question-dialog";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { deferredDialog } from "@/components/shared/deferred-dialog";
import { NewFolderDialog } from "@/components/shared/NewFolderDialog";
import { Toaster } from "@/components/ui/toaster";
import { UpdateUnsavedDialog } from "@/components/update-unsaved-dialog";
import { VersionGateModal } from "@/components/VersionGateModal";
import { AppExportDialogs } from "@/components/workspace/app-export-dialogs";
import { ImageTabPane } from "@/components/workspace/ImageTabPane";
import { PageFallback } from "@/components/workspace/PageFallback";
import { PageContent } from "@/components/workspace/page-content";
import {
  UNDER_HEADER_PAGES,
  Workspace,
  WorkspacePane,
} from "@/components/workspace/Workspace";
import { useAcpToolRunner } from "@/hooks/use-acp-tool-runner";
import { useAiGenerate } from "@/hooks/use-ai-generate";
import { useAppExport } from "@/hooks/use-app-export";
import { useAppStartup } from "@/hooks/use-app-startup";
import { useAppUpdater } from "@/hooks/use-app-updater";
import { useDialogWindowDrag } from "@/hooks/use-dialog-window-drag";
import { useLibraryProblem } from "@/hooks/use-library-problem";
import { useMountedImageTabs } from "@/hooks/use-mounted-image-tabs";
import { usePersistedViewMode } from "@/hooks/use-persisted-view-mode";
import { useWindowBounds } from "@/hooks/use-window-bounds";
import { createProject } from "@/lib/create-project";
import { RELEASE_FEATURES } from "@/lib/release-features";
import {
  dialogClose as playDialogClose,
  dialogOpen as playDialogOpen,
} from "@/lib/sounds";
import { visibleTabIds } from "@/stores/tab-splits";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useFolderStore } from "@/stores/use-folder-store";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { useLicenseStore } from "@/stores/use-license-store";
import { openSettings } from "@/stores/use-settings-dialog-store";
import { type ProjectTabEntry, useTabsStore } from "@/stores/use-tabs-store";
import { toggleCaptureToolbar } from "@/studio/capture-bridge/capture-actions";
import { openRecorder } from "@/studio/stores/studio-ui-store";
import { importVideoFromDisk } from "@/studio/studio-actions";
import { RecorderDialogHost, StudioHost } from "@/studio/studio-host";

// Pages and heavy dialogs load on first use so startup only parses the
// gallery shell. Each one pulls large dependencies (Konva, recharts, the
// Gemini SDK, the chat renderer) that most sessions never touch.
const LicenseActivation = lazy(() =>
  import("@/components/LicenseActivation").then((m) => ({
    default: m.LicenseActivation,
  }))
);
const OnboardingPage = lazy(() =>
  import("@/components/OnboardingPage").then((m) => ({
    default: m.OnboardingPage,
  }))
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

// Closed at the start, so their code comes after the first screen.
const NewProjectDialog = deferredDialog(() =>
  import("@/components/gallery/NewProjectDialog").then(
    (m) => m.NewProjectDialog
  )
);
const CommandPalette = deferredDialog(() =>
  import("@/components/command-palette").then((m) => m.CommandPalette)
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
  | "styles"
  | "archive";

function UpdateChecker() {
  useAppUpdater();
  return (
    <>
      <UpdateUnsavedDialog />
      <QuitQuestionDialog />
    </>
  );
}

function LibraryProblemNotice() {
  useLibraryProblem();
  return null;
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
  const [openAiProjectId, setOpenAiProjectId] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  // The chat panel (markdown, syntax highlighting, diff viewer) is only
  // downloaded the first time the assistant is opened, then stays mounted.
  const [chatEverOpened, setChatEverOpened] = useState(false);
  if (chatOpen && !chatEverOpened) {
    setChatEverOpened(true);
  }

  const thumbnails = useGalleryStore((s) => s.thumbnails);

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

  const isStarting = useAppStartup(page);
  const isValidated = useLicenseStore((s) => s.isValidated);
  const licenseGateOpen = useLicenseStore((s) => s.gateOpen);
  const closeLicenseGate = useLicenseStore((s) => s.closeLicenseGate);
  const onboardingCompleted = useAppSettingsStore((s) => s.onboardingCompleted);
  const setOnboardingCompleted = useAppSettingsStore(
    (s) => s.setOnboardingCompleted
  );

  // ACP tool runner: handle tool calls from AI agents
  useAcpToolRunner();

  const aiGenerate = useAiGenerate();
  const appExport = useAppExport();

  if (isStarting && !hasPassedInitialLoadRef.current) {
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

  // Single entry point for "navigate to a page" used by the tab strip's + menu
  // and the command palette. Generate is special-cased so its source state is
  // primed before the page tab opens.
  const goToPage = (p: Page) => {
    if (p === "ai-generate") {
      aiGenerate.openFromGallery();
    } else if (p === "settings") {
      openSettings();
    } else {
      openPageTab(p);
    }
  };

  // No centre card: pages sit straight on the app floor.
  const contentClass = "bs-stage";

  const editorAi = {
    canvasWidth: aiGenerate.canvasWidth,
    canvasHeight: aiGenerate.canvasHeight,
    editorLayers: aiGenerate.editorLayers,
    onClose: aiGenerate.close,
    onSaveAsImage: aiGenerate.saveAsImage,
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
                  onExportClick={appExport.exportOne}
                  onNewFolderClick={() => setNewFolderOpen(true)}
                  onNewProjectClick={() => setNewProjectOpen(true)}
                  onThumbnailClick={openTab}
                  viewMode={viewMode}
                />
              </div>
              {showGallery && (
                <div className="bs-island-dock absolute inset-x-0 bottom-0 z-20 px-3 pb-3">
                  <BottomToolbar
                    onAddVideoClick={() => setShowExtractor(true)}
                    onArchiveClick={() => openPageTab("archive")}
                    onExportSelected={appExport.exportSelected}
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

            {/* Image editors: one per image tab, mounted while its tab is open */}
            {imageTabs.map((tab) => {
              const thumbnail = thumbnails.find(
                (t) => t.id === tab.thumbnailId
              );
              return thumbnail && mountedImageTabs.has(tab.id) ? (
                <ImageTabPane
                  ai={editorAi}
                  key={tab.id}
                  onAiGenerate={aiGenerate.openFromEditor}
                  onClose={() => openPageTab("gallery")}
                  onExport={appExport.exportOne}
                  rightPanel={
                    aiGenerate.rightPanel?.tabId === tab.id
                      ? aiGenerate.rightPanel.kind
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
                    <PageContent
                      aiGenerate={aiGenerate}
                      onOpenAiProject={setOpenAiProjectId}
                      openAiProjectId={openAiProjectId}
                      page={tab.page}
                    />
                  </Suspense>
                </WorkspacePane>
              ) : null
            )}
          </Workspace>

          <Suspense fallback={null}>
            {showExtractor && (
              <VideoExtractor onClose={() => setShowExtractor(false)} />
            )}
            <AppExportDialogs appExport={appExport} />
            {licenseGateOpen && !isValidated && (
              <div className="fixed inset-0 z-[1100]" data-app-layer="">
                <LicenseActivation onBack={closeLicenseGate} />
              </div>
            )}
          </Suspense>
          <NewProjectDialog
            onCreate={createProject}
            onOpenChange={setNewProjectOpen}
            open={newProjectOpen}
          />
          <NewFolderDialog
            onCreate={(name, color) =>
              useFolderStore.getState().createFolder(name, color)
            }
            onOpenChange={(open) => {
              if (open) {
                playDialogOpen();
              } else {
                playDialogClose();
              }
              setNewFolderOpen(open);
            }}
            open={newFolderOpen}
            title="New Folder"
          />
          <SettingsDialog />
          <RecorderDialogHost />
          <CommandPaletteShortcut
            onOpenChange={setCommandOpen}
            open={commandOpen}
          />
          <CommandPalette
            onAddVideo={() => setShowExtractor(true)}
            onAiGenerate={aiGenerate.openFromGallery}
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
          <LibraryProblemNotice />
          <WindowBoundsManager />
          <DialogWindowDrag />
          <AgentPermissionPrompt />
          <StudioHost />
        </div>
        {RELEASE_FEATURES.assistant && (
          <Sidebar
            aria-label="Assistant"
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
