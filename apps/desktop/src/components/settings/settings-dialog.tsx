// Settings as a dialog over the whole window: a list of tabs on the left and
// the chosen section on the right, scrolling inside the dialog. Everything
// that opens Settings goes through `use-settings-dialog-store`.

import { Badge } from "@repo/ui/badge";
import { Button } from "@repo/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@repo/ui/dialog";
import { DialogContainerContext } from "@repo/ui/dialog-container";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@repo/ui/tabs";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Bot,
  Cable,
  Camera,
  Compass,
  Cpu,
  HardDrive,
  Lock,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useState,
} from "react";
import { PageFallback } from "@/components/workspace/PageFallback";
import { FEEDBACK_URL } from "@/lib/feedback";
import {
  isExperimentalSettingsTab,
  type SettingsTabId,
  shownSettingsTab,
  visibleSettingsTabs,
} from "@/lib/settings-tabs";
import { dialogClose, dialogOpen, click as playClick } from "@/lib/sounds";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useSettingsDialogStore } from "@/stores/use-settings-dialog-store";

// The sections bring the backup code (zip) and the AI provider list with
// them, so they load the first time Settings opens.
const SettingsSection = lazy(() =>
  import("@/components/SettingsPage").then((m) => ({
    default: m.SettingsSection,
  }))
);

const TAB_LABELS: Record<SettingsTabId, string> = {
  general: "General",
  capture: "Capture",
  discovery: "Discovery",
  ai: "AI",
  "local-ai": "Local AI",
  "mcp-bridge": "MCP bridge",
  "agent-policy": "Agent policy",
  storage: "Storage",
  privacy: "Privacy",
  updates: "Updates",
};

const TAB_ICONS: Record<SettingsTabId, ReactNode> = {
  general: <SlidersHorizontal />,
  capture: <Camera />,
  discovery: <Compass />,
  ai: <Bot />,
  "local-ai": <Cpu />,
  "mcp-bridge": <Cable />,
  "agent-policy": <ShieldCheck />,
  storage: <HardDrive />,
  privacy: <Lock />,
  updates: <RefreshCw />,
};

/** The list is three groups, told apart by a little space. */
const TAB_GROUPS: { id: string; tabs: SettingsTabId[] }[] = [
  { id: "app", tabs: ["discovery", "general"] },
  {
    id: "ai",
    tabs: ["ai", "capture", "local-ai", "mcp-bridge", "agent-policy"],
  },
  { id: "data", tabs: ["storage", "privacy", "updates"] },
];

const TOASTS = "[data-sileo-viewport]";

const TAB_CLASS =
  "h-8 flex-none justify-start gap-2.5 rounded-lg px-2.5 py-0 font-normal text-muted-foreground text-sm hover:bg-[var(--bs-option)] hover:text-foreground data-active:bg-[var(--bs-glass-active)] data-active:font-medium data-active:text-foreground dark:data-active:border-transparent dark:data-active:bg-[var(--bs-glass-active)] @max-[34rem]/settings:justify-center @max-[34rem]/settings:px-0";

export function SettingsDialog() {
  const open = useSettingsDialogStore((s) => s.open);
  const tab = useSettingsDialogStore((s) => s.tab);
  const setTab = useSettingsDialogStore((s) => s.setTab);
  const closeSettings = useSettingsDialogStore((s) => s.closeSettings);
  const experimentalFeaturesEnabled = useAppSettingsStore(
    (s) => s.experimentalFeaturesEnabled
  );
  // A backup being written or read must finish before Settings can close
  // or change tab.
  const [busy, setBusy] = useState(false);
  // Settings, and every dialog opened from inside it, mount here and not in
  // the pane on screen. The place is in the app, before the toasts, so a
  // toast (a saved key, the "delete everything?" question) shows over the
  // backdrop and can be answered.
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const container = useMemo(() => ({ current: host }), [host]);

  useEffect(() => {
    if (open) {
      dialogOpen();
    }
  }, [open]);

  const visible = visibleSettingsTabs(experimentalFeaturesEnabled);
  const shown = shownSettingsTab(tab, experimentalFeaturesEnabled);

  return (
    <DialogContainerContext.Provider value={container}>
      <div data-dialog-container="window" ref={setHost} />
      <Dialog
        onOpenChange={(next, details) => {
          if (next || busy) {
            return;
          }
          // A click on a toast is not a click outside Settings.
          const target = details?.event?.target;
          if (target instanceof Element && target.closest(TOASTS)) {
            return;
          }
          dialogClose();
          closeSettings();
        }}
        open={open}
      >
        <DialogContent
          aria-describedby={undefined}
          className="bs-settings @container/settings"
          showCloseButton={false}
        >
          <Tabs
            className="h-full min-h-0 w-full gap-0"
            onValueChange={(value) => {
              playClick();
              setTab(value as SettingsTabId);
            }}
            orientation="vertical"
            value={shown}
          >
            <div className="flex @max-[34rem]/settings:w-13 w-48 shrink-0 flex-col @max-[34rem]/settings:px-2 px-3 pt-4 pb-3">
              <DialogTitle className="@max-[34rem]/settings:sr-only px-2.5 pb-3 font-semibold text-base">
                Settings
              </DialogTitle>
              <TabsList className="h-auto w-full flex-col items-stretch justify-start gap-3 rounded-none bg-transparent p-0">
                {TAB_GROUPS.map((group) => (
                  <div
                    className="flex flex-col gap-0.5"
                    key={group.id}
                    role="presentation"
                  >
                    {group.tabs
                      .filter((id) => visible.includes(id))
                      .map((id) => (
                        <TabsTrigger
                          aria-label={TAB_LABELS[id]}
                          className={TAB_CLASS}
                          disabled={busy}
                          key={id}
                          title={TAB_LABELS[id]}
                          value={id}
                        >
                          {TAB_ICONS[id]}
                          <span className="@max-[34rem]/settings:hidden truncate">
                            {TAB_LABELS[id]}
                          </span>
                        </TabsTrigger>
                      ))}
                  </div>
                ))}
              </TabsList>
              <Button
                aria-label="Feedback"
                className="mt-auto h-8 justify-start @max-[34rem]/settings:justify-center gap-2.5 rounded-lg @max-[34rem]/settings:px-0 px-2.5 font-normal text-muted-foreground hover:text-foreground"
                onClick={() => {
                  playClick();
                  // The feedback board opens in the system browser: no
                  // remote script runs inside the app window.
                  openUrl(FEEDBACK_URL);
                }}
                size="sm"
                title="Report a bug or suggest a feature"
                type="button"
                variant="ghost"
              >
                <MessageSquareText className="size-4" />
                <span className="@max-[34rem]/settings:hidden">Feedback</span>
              </Button>
            </div>

            <div className="bs-settings-pane flex min-w-0 flex-1 flex-col overflow-hidden">
              <div className="flex shrink-0 items-center justify-between gap-3 pt-3 pr-3 pb-2 pl-6">
                <div className="flex min-w-0 items-center gap-2">
                  <h3 className="truncate font-semibold text-base">
                    {TAB_LABELS[shown]}
                  </h3>
                  {isExperimentalSettingsTab(shown) && (
                    // Neutral, not red: red reads as an error.
                    <Badge
                      className="font-normal text-muted-foreground"
                      variant="outline"
                    >
                      Experimental
                    </Badge>
                  )}
                </div>
                <DialogClose
                  disabled={busy}
                  render={
                    <Button
                      aria-label="Close settings"
                      className="rounded-full bg-[var(--bs-glass-active)]"
                      size="icon-sm"
                      title="Close settings"
                      variant="ghost"
                    />
                  }
                >
                  <X />
                </DialogClose>
              </div>
              <TabsContent
                // The room for the scrollbar is always there, so a short tab
                // and a long one keep their rows on the same line.
                className="min-h-0 flex-1 overflow-y-auto pt-1 pr-1.5 pb-5 pl-4 [scrollbar-gutter:stable]"
                // A new panel per tab, so each section opens at its top.
                key={shown}
                value={shown}
              >
                <Suspense fallback={<PageFallback bare />}>
                  <SettingsSection onBusyChange={setBusy} tab={shown} />
                </Suspense>
              </TabsContent>
            </div>
          </Tabs>
        </DialogContent>
      </Dialog>
    </DialogContainerContext.Provider>
  );
}
