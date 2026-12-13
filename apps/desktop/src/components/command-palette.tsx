import { toast } from "@yusufceng1z/ding-react";
import { Command } from "cmdk";
import { SearchIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { filterCommand } from "@/components/command-palette/command-filter";
import {
  actionCommands,
  navigationCommands,
  type PaletteActions,
  type RunCommand,
  themeCommands,
} from "@/components/command-palette/palette-commands";
import {
  CommandGroup,
  PaletteSeparator,
} from "@/components/command-palette/palette-items";
import { ProjectsGroup } from "@/components/command-palette/projects-group";
import { SystemGroup } from "@/components/command-palette/system-group";
import { YoutubeGroup } from "@/components/command-palette/youtube-group";
import { click as playClick } from "@/lib/sounds";
import { getYoutubeApiKey } from "@/lib/youtube-store";
import {
  type AppTheme,
  useAppSettingsStore,
} from "@/stores/use-app-settings-store";

type CommandPaletteProps = PaletteActions & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Ctrl/Cmd+K command palette. The dialog mounts only while open, so the
 * query and the project paging start fresh every time it opens.
 */
export function CommandPalette({
  open,
  onOpenChange,
  ...actions
}: CommandPaletteProps) {
  const [youtubeApiKey, setYoutubeApiKey] = useState<string | null>(null);

  useEffect(() => {
    getYoutubeApiKey()
      .then(setYoutubeApiKey)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [open, onOpenChange]);

  if (!open) {
    return null;
  }
  return (
    <PaletteDialog
      actions={actions}
      onClose={() => onOpenChange(false)}
      youtubeApiKey={youtubeApiKey}
    />
  );
}

function PaletteDialog({
  actions,
  onClose,
  youtubeApiKey,
}: {
  actions: PaletteActions;
  onClose: () => void;
  youtubeApiKey: string | null;
}) {
  const setTheme = useAppSettingsStore((s) => s.setTheme);
  const [search, setSearch] = useState("");

  const run: RunCommand = (fn) => {
    playClick();
    onClose();
    fn();
  };

  const switchTheme = async (theme: AppTheme) => {
    await setTheme(theme);
    toast.success(`Theme: ${theme}`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-start justify-center pt-[15vh]">
      <button
        aria-label="Close command palette"
        className="absolute inset-0 cursor-default bg-black/50"
        onMouseDown={onClose}
        tabIndex={-1}
        type="button"
      />
      <div className="relative z-10 w-full max-w-[580px] overflow-hidden rounded-xl border border-border bg-popover shadow-2xl">
        <Command
          className="flex flex-col"
          filter={filterCommand}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              onClose();
            }
          }}
        >
          <div className="flex items-center gap-3 border-border border-b px-4">
            <SearchIcon className="size-5 shrink-0 text-muted-foreground" />
            <Command.Input
              autoFocus
              className="h-14 w-full bg-transparent py-3 text-base outline-none placeholder:text-muted-foreground"
              onValueChange={setSearch}
              placeholder="Search commands, projects, YouTube..."
              value={search}
            />
          </div>

          <Command.List className="max-h-[500px] overflow-y-auto overflow-x-hidden p-1.5">
            <Command.Empty className="py-8 text-center text-muted-foreground text-sm">
              No results found.
            </Command.Empty>
            <CommandGroup
              commands={navigationCommands(actions, run)}
              heading="Go to"
            />
            <PaletteSeparator />
            <CommandGroup
              commands={actionCommands(actions, run)}
              heading="Actions"
            />
            <PaletteSeparator />
            <CommandGroup
              commands={themeCommands(switchTheme)}
              heading="Theme"
            />
            <PaletteSeparator />
            <SystemGroup run={run} />
            <ProjectsGroup run={run} search={search} />
            {youtubeApiKey && (
              <YoutubeGroup apiKey={youtubeApiKey} run={run} search={search} />
            )}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
