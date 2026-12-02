import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@repo/ui/alert-dialog";
import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import * as sounds from "@/lib/sounds";

/**
 * How the confirm button looks. `destructive` is the solid red button of the
 * bulk and trash dialogs, `destructive-soft` the button's own destructive
 * variant used by the gallery dialogs.
 */
export type ConfirmTone = "default" | "destructive" | "destructive-soft";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  tone?: ConfirmTone;
  /** When set, both buttons are disabled while true and the confirm button shows `busyLabel`. */
  isProcessing?: boolean;
  busyLabel?: string;
}

const TONE_PROPS = {
  default: {},
  destructive: {
    className:
      "bg-destructive text-destructive-foreground hover:bg-destructive/90",
  },
  "destructive-soft": { variant: "destructive" },
} as const;

export type ConfirmDialogEntry<K extends string> = Omit<
  ConfirmDialogProps,
  "open" | "onOpenChange"
> & { id: K };

/** Several confirm dialogs of one page, at most one open (`openId`). */
export function ConfirmDialogSet<K extends string>({
  dialogs,
  openId,
  onClose,
}: {
  dialogs: ConfirmDialogEntry<K>[];
  openId: K | null;
  onClose: () => void;
}) {
  return dialogs.map(({ id, ...dialog }) => (
    <ConfirmDialog
      key={id}
      {...dialog}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open={openId === id}
    />
  ));
}

/** A confirm / cancel alert dialog with the app's click sounds. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  tone = "default",
  isProcessing,
  busyLabel,
}: ConfirmDialogProps) {
  return (
    <AlertDialog onOpenChange={onOpenChange} open={open}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            disabled={isProcessing}
            onClick={() => sounds.click()}
          >
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            {...TONE_PROPS[tone]}
            disabled={isProcessing}
            onClick={() => {
              if (tone === "default") sounds.success();
              else sounds.delete_();
              onConfirm();
            }}
          >
            {isProcessing && busyLabel ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" />
                {busyLabel}
              </>
            ) : (
              confirmLabel
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
