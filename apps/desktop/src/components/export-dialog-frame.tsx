import {
  Credenza,
  CredenzaContent,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import type { ReactNode } from "react";

interface ExportDialogFrameProps {
  title: string;
  onClose: () => void;
  /** The options; they scroll when the window is shorter than the dialog. */
  children: ReactNode;
  footer: ReactNode;
}

/**
 * The Export dialog's frame: the app's Credenza (backdrop, Escape, focus, the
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
    <Credenza
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
    >
      <CredenzaContent className="flex max-h-[calc(100%-2rem)] flex-col gap-0 p-0 sm:max-w-md">
        <CredenzaHeader className="not-in-drawer:px-6 not-in-drawer:pt-6 not-in-drawer:pb-4">
          <CredenzaTitle>{title}</CredenzaTitle>
        </CredenzaHeader>
        <div
          className="min-h-0 flex-1 space-y-4 overflow-y-auto pb-2 not-in-drawer:px-6"
          data-slot="export-dialog-body"
        >
          {children}
        </div>
        <CredenzaFooter className="not-in-drawer:px-6 not-in-drawer:pt-4 not-in-drawer:pb-6">{footer}</CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}
