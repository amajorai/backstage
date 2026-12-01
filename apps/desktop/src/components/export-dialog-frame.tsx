import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@repo/ui/dialog";
import type { ReactNode } from "react";

interface ExportDialogFrameProps {
  title: string;
  onClose: () => void;
  /** The options; they scroll when the window is shorter than the dialog. */
  children: ReactNode;
  footer: ReactNode;
}

/**
 * The Export dialog's frame: the app's Dialog (backdrop, Escape, focus, the
 * pane it belongs to), so its Select menus open above it like in every other
 * dialog. Title and footer stay put while the options scroll.
 */
export function ExportDialogFrame({
  title,
  onClose,
  children,
  footer,
}: ExportDialogFrameProps) {
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
    >
      <DialogContent className="flex max-h-[calc(100%-2rem)] flex-col gap-0 p-0 sm:max-w-md">
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div
          className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-2"
          data-slot="export-dialog-body"
        >
          {children}
        </div>
        <DialogFooter className="px-6 pt-4 pb-6">{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
