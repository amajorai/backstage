"use client";

import {
  Credenza,
  CredenzaAction,
  CredenzaCancel,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { SiteDialogs } from "./site-dialogs";

/** Asks before something that cannot be taken back. */
export function ConfirmDialog({
  action,
  body,
  busy,
  onConfirm,
  onOpenChange,
  open,
  stay,
  title,
}: {
  /** The button that does it. */
  action: string;
  body: string;
  busy: boolean;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  /** The button that leaves everything as it is. */
  stay: string;
  title: string;
}) {
  return (
    <SiteDialogs>
      <Credenza onOpenChange={onOpenChange} open={open} variant="alert">
        <CredenzaContent className="so-modal" drawerClassName="so-modal">
          <CredenzaHeader>
            <CredenzaTitle>{title}</CredenzaTitle>
            <CredenzaDescription>{body}</CredenzaDescription>
          </CredenzaHeader>
          <CredenzaFooter>
            <CredenzaCancel variant="secondary">{stay}</CredenzaCancel>
            <CredenzaAction
              disabled={busy}
              onClick={onConfirm}
              variant="contrast"
            >
              {action}
            </CredenzaAction>
          </CredenzaFooter>
        </CredenzaContent>
      </Credenza>
    </SiteDialogs>
  );
}
