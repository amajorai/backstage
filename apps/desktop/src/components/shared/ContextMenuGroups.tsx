import { ContextMenuItem, ContextMenuSeparator } from "@repo/ui/context-menu";
import type { LucideIcon } from "lucide-react";
import { Fragment } from "react";
import * as sounds from "@/lib/sounds";

export interface ContextMenuEntry {
  label: string;
  run: () => void;
  icon?: LucideIcon;
  /** Red item that plays the delete sound. */
  destructive?: boolean;
  /** Sound played before `run`; defaults to the click (or delete) sound. */
  sound?: () => void;
}

/** Context menu items in groups, with a separator between groups. */
export function ContextMenuGroups({
  groups,
}: {
  groups: ContextMenuEntry[][];
}) {
  return groups.map((group, index) => (
    <Fragment key={group[0]?.label ?? index}>
      {index > 0 && <ContextMenuSeparator />}
      {group.map(({ label, run, icon: Icon, destructive, sound }) => (
        <ContextMenuItem
          key={label}
          onClick={() => {
            (sound ?? (destructive ? sounds.delete_ : sounds.click))();
            run();
          }}
          variant={destructive ? "destructive" : undefined}
        >
          {Icon && <Icon className="mr-2 size-4" />}
          {label}
        </ContextMenuItem>
      ))}
    </Fragment>
  ));
}
