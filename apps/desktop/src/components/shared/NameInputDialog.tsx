import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaBody,
  CredenzaClose,
  CredenzaContent,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Input } from "@repo/ui/input";
import type { ReactNode } from "react";
import { isComposing } from "@/lib/shortcut-match";
import * as sounds from "@/lib/sounds";

export interface NameInputDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Called with the trimmed name; never with an empty one. */
  onSubmit: (name: string) => void;
  submitLabel: string;
  placeholder?: string;
  autoFocus?: boolean;
  /** Extra fields under the name input (for example a color picker). */
  children?: ReactNode;
}

/** Dialog with one name field, Cancel and a submit button (Enter submits too). */
export function NameInputDialog({
  open,
  onOpenChange,
  title,
  value,
  onValueChange,
  onSubmit,
  submitLabel,
  placeholder,
  autoFocus,
  children,
}: NameInputDialogProps) {
  const name = value.trim();
  return (
    <Credenza onOpenChange={onOpenChange} open={open}>
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle>{title}</CredenzaTitle>
        </CredenzaHeader>
        <CredenzaBody className="grid gap-4">
          <Input
            autoFocus={autoFocus}
            onChange={(e) => onValueChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && name && !isComposing(e)) {
                onSubmit(name);
              }
            }}
            placeholder={placeholder}
            value={value}
          />
          {children}
        </CredenzaBody>
        <CredenzaFooter>
          <CredenzaClose
            render={<Button onClick={() => sounds.click()} variant="ghost" />}
          >
            Cancel
          </CredenzaClose>
          <Button
            disabled={!name}
            onClick={() => {
              sounds.success();
              onSubmit(name);
            }}
          >
            {submitLabel}
          </Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}
