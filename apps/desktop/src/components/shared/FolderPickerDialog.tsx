import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaClose,
  CredenzaContent,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";

/** One choice in the picker; `id` null means "no folder". */
export interface FolderOption {
  id: string | null;
  label: string;
  icon?: LucideIcon;
  /** Text color, for folders that have one. */
  color?: string | null;
}

interface FolderPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  options: FolderOption[];
  /** The option to highlight (where the item already is). */
  activeId?: string | null;
  onPick: (id: string | null) => void;
  /** Shown under the options, for example when there are no folders yet. */
  footnote?: ReactNode;
}

/** "Move to folder" dialog: one row per folder plus a "no folder" row. */
export function FolderPickerDialog({
  open,
  onOpenChange,
  title,
  options,
  activeId,
  onPick,
  footnote,
}: FolderPickerDialogProps) {
  return (
    <Credenza onOpenChange={onOpenChange} open={open}>
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle>{title}</CredenzaTitle>
        </CredenzaHeader>
        <div className="flex flex-col gap-1">
          {options.map(({ id, label, icon: Icon, color }) => (
            <button
              className={cn(
                "flex items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-muted",
                activeId !== undefined && activeId === id && "bg-muted"
              )}
              key={id ?? ""}
              onClick={() => {
                sounds.click();
                onPick(id);
              }}
              style={color ? { color } : undefined}
              type="button"
            >
              {Icon && <Icon className="size-4 text-muted-foreground" />}
              {label}
            </button>
          ))}
          {footnote}
        </div>
        <CredenzaFooter>
          <CredenzaClose render={<Button variant="ghost" />}>Cancel</CredenzaClose>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}
