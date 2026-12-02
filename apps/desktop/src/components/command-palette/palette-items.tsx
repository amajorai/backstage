import { Command } from "cmdk";
import type { ReactNode } from "react";

/** One selectable palette row. */
export type PaletteCommand = {
  /** cmdk value, unique within the palette. */
  value: string;
  label: string;
  icon: ReactNode;
  keywords?: string[];
  onSelect: () => void;
  shortcut?: string;
  suffix?: ReactNode;
};

export function PaletteGroup({
  heading,
  children,
}: {
  heading: string;
  children: ReactNode;
}) {
  return (
    <Command.Group
      className="[&_[cmdk-group-heading]]:mb-0.5 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:text-xs"
      heading={heading}
    >
      {children}
    </Command.Group>
  );
}

export function PaletteSeparator() {
  return <Command.Separator className="my-1 h-px bg-border" />;
}

/** Muted note at the right of a row, such as a channel name. */
export function RowHint({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 text-muted-foreground text-xs">{children}</span>
  );
}

export function StateBadge({ enabled }: { enabled: boolean }) {
  return (
    <span
      className={`shrink-0 rounded-full px-1.5 py-0.5 font-medium text-xs ${
        enabled
          ? "bg-green-500/15 text-green-500"
          : "bg-muted text-muted-foreground"
      }`}
    >
      {enabled ? "On" : "Off"}
    </span>
  );
}

/** Muted full-width row (loading state, "show more"). */
export const MUTED_ROW_CLASS =
  "flex cursor-default items-center gap-2 rounded-lg px-2 py-2.5 text-muted-foreground text-sm";

export function PaletteItem({ command }: { command: PaletteCommand }) {
  const {
    value,
    label,
    icon,
    keywords = [],
    onSelect,
    shortcut,
    suffix,
  } = command;
  return (
    <Command.Item
      className="flex cursor-default select-none items-center gap-2.5 rounded-lg px-2 py-2.5 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground data-[selected=true]:[&_svg]:text-accent-foreground"
      // The visible label is searchable too, so "check for updates" matches.
      keywords={[...keywords, label]}
      onSelect={onSelect}
      value={value}
    >
      {icon}
      <span className="flex-1 truncate">{label}</span>
      {suffix}
      {shortcut && (
        <span className="ml-auto text-muted-foreground text-xs">
          {shortcut}
        </span>
      )}
    </Command.Item>
  );
}

/** A headed group of rows from a command table. */
export function CommandGroup({
  heading,
  commands,
}: {
  heading: string;
  commands: PaletteCommand[];
}) {
  return (
    <PaletteGroup heading={heading}>
      {commands.map((command) => (
        <PaletteItem command={command} key={command.value} />
      ))}
    </PaletteGroup>
  );
}
