import {
  ArchiveIcon,
  CircleDotIcon,
  FileVideoIcon,
  FolderPlusIcon,
  GalleryThumbnailsIcon,
  MonitorIcon,
  MoonIcon,
  PlusIcon,
  ScreenShareIcon,
  SettingsIcon,
  SparklesIcon,
  SunIcon,
  SwatchBookIcon,
  TrashIcon,
  TvIcon,
  VideoIcon,
} from "lucide-react";
import type { AppTheme } from "@/stores/use-app-settings-store";
import { captureShortcutLabelNow } from "@/studio/capture-bridge/capture-settings-store";
import {
  isMacPlatform,
  recorderHotkeyLabels,
} from "@/studio/recorder/recorder-hotkeys";
import type { PaletteCommand } from "./palette-items";

/** Pages the palette can open. */
export type PalettePage =
  | "gallery"
  | "ai-generate"
  | "trash"
  | "settings"
  | "explore"
  | "styles"
  | "archive";

/** App callbacks behind the palette's commands. */
export interface PaletteActions {
  onPageChange: (page: PalettePage) => void;
  onNewProject: () => void;
  onNewFolder: () => void;
  onAddVideo: () => void;
  onAiGenerate: () => void;
  /** Opens the record dialog. */
  onNewRecording?: () => void;
  /** Imports a video file into a new video project. */
  onImportVideo?: () => void;
  /** Shows or hides the capture toolbar. */
  onCaptureToolbar?: () => void;
}

/** Plays the click sound, closes the palette, then runs fn. */
export type RunCommand = (fn: () => void) => void;

type CommandSpec = Omit<PaletteCommand, "onSelect">;

const NAVIGATION: (Omit<CommandSpec, "value"> & { page: PalettePage })[] = [
  {
    page: "gallery",
    label: "Gallery",
    icon: <GalleryThumbnailsIcon />,
    keywords: ["home", "projects", "gallery"],
    shortcut: "Home",
  },
  {
    page: "explore",
    label: "Explore YouTube",
    icon: <TvIcon />,
    keywords: ["explore", "youtube", "community", "remix", "browse", "videos"],
  },
  {
    page: "ai-generate",
    label: "AI Generate",
    icon: <SparklesIcon />,
    keywords: ["ai", "generate", "gemini", "image"],
  },
  {
    page: "styles",
    label: "Styles",
    icon: <SwatchBookIcon />,
    keywords: ["style", "reference", "videos", "captions", "pace", "look"],
  },
  {
    page: "trash",
    label: "Trash",
    icon: <TrashIcon />,
    keywords: ["trash", "deleted", "recycle"],
  },
  {
    page: "archive",
    label: "Archive",
    icon: <ArchiveIcon />,
    keywords: ["archive", "archived"],
  },
  {
    page: "settings",
    label: "Settings",
    icon: <SettingsIcon />,
    keywords: ["settings", "preferences", "config"],
  },
];

type ActionHandler = Exclude<keyof PaletteActions, "onPageChange">;

const ACTIONS: (CommandSpec & { handler: ActionHandler })[] = [
  {
    handler: "onNewRecording",
    value: "new-recording",
    label: "New Recording",
    icon: <CircleDotIcon />,
    keywords: ["record", "screen", "capture", "video", "cap"],
  },
  {
    handler: "onImportVideo",
    value: "import-video",
    label: "Import Video to Edit",
    icon: <FileVideoIcon />,
    keywords: ["import", "video", "edit", "open", "file"],
  },
  {
    handler: "onCaptureToolbar",
    value: "capture-toolbar",
    label: "Capture Toolbar",
    icon: <ScreenShareIcon />,
    keywords: ["capture", "toolbar", "screenshot", "screen", "record", "snip"],
  },
  {
    handler: "onNewProject",
    value: "new-project",
    label: "New Project",
    icon: <PlusIcon />,
    keywords: ["new", "create", "project", "canvas", "design"],
  },
  {
    handler: "onNewFolder",
    value: "new-folder",
    label: "New Folder",
    icon: <FolderPlusIcon />,
    keywords: ["new", "create", "folder", "organize"],
  },
  {
    handler: "onAiGenerate",
    value: "ai-generate-action",
    label: "Generate with AI",
    icon: <SparklesIcon />,
    keywords: ["ai", "generate", "image", "gemini", "create"],
  },
  {
    handler: "onAddVideo",
    value: "add-video",
    label: "Extract Video Frames",
    icon: <VideoIcon />,
    keywords: ["video", "extract", "frames", "import"],
  },
];

const THEMES: (Omit<CommandSpec, "value"> & { theme: AppTheme })[] = [
  {
    theme: "light",
    label: "Light Mode",
    icon: <SunIcon />,
    keywords: ["light", "theme", "appearance", "white", "bright"],
  },
  {
    theme: "dark",
    label: "Dark Mode",
    icon: <MoonIcon />,
    keywords: ["dark", "theme", "appearance", "black", "night"],
  },
  {
    theme: "system",
    label: "System Theme",
    icon: <MonitorIcon />,
    keywords: ["system", "theme", "appearance", "auto", "os"],
  },
];

/** "Go to" rows, one per page. */
export function navigationCommands(
  actions: PaletteActions,
  run: RunCommand
): PaletteCommand[] {
  return NAVIGATION.map(({ page, ...spec }) => ({
    ...spec,
    value: `go-${page}`,
    onSelect: () => run(() => actions.onPageChange(page)),
  }));
}

/** "Actions" rows; optional actions appear only when the app provides them. */
export function actionCommands(
  actions: PaletteActions,
  run: RunCommand
): PaletteCommand[] {
  return ACTIONS.flatMap(({ handler, ...spec }) => {
    const action = actions[handler];
    if (!action) {
      return [];
    }
    let shortcut: string | undefined;
    if (handler === "onNewRecording") {
      shortcut = recorderHotkeyLabels(isMacPlatform()).record;
    } else if (handler === "onCaptureToolbar") {
      shortcut = captureShortcutLabelNow("toggleToolbar") || undefined;
    }
    return [{ ...spec, shortcut, onSelect: () => run(action) }];
  });
}

/** "Theme" rows. */
export function themeCommands(
  switchTheme: (theme: AppTheme) => void
): PaletteCommand[] {
  return THEMES.map(({ theme, ...spec }) => ({
    ...spec,
    value: `theme-${theme}`,
    onSelect: () => switchTheme(theme),
  }));
}
