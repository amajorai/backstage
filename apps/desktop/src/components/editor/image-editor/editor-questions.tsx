// The two questions about unsaved work: on leaving, and after a crash.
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
import { click as playClick, success as playSuccess } from "@/lib/sounds";

interface QuestionProps {
  onOpenChange: (open: boolean) => void;
  open: boolean;
}

export function LeaveQuestion({
  onLeave,
  onOpenChange,
  open,
}: QuestionProps & { onLeave: () => void }) {
  return (
    <Credenza onOpenChange={onOpenChange} open={open} variant="alert">
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle>Unsaved Changes</CredenzaTitle>
          <CredenzaDescription>
            You have unsaved changes. Are you sure you want to leave? Your
            changes will be lost.
          </CredenzaDescription>
        </CredenzaHeader>
        <CredenzaFooter>
          <CredenzaCancel>Cancel</CredenzaCancel>
          <CredenzaAction
            onClick={() => {
              playClick();
              onOpenChange(false);
              onLeave();
            }}
          >
            Leave
          </CredenzaAction>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}

export function RecoverQuestion({
  onDiscard,
  onOpenChange,
  onRecover,
  open,
}: QuestionProps & { onDiscard: () => void; onRecover: () => void }) {
  return (
    <Credenza onOpenChange={onOpenChange} open={open} variant="alert">
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle>Recover Unsaved Work?</CredenzaTitle>
          <CredenzaDescription>
            Auto-saved work from a previous session was found. Recover it or
            discard to use the last saved version.
          </CredenzaDescription>
        </CredenzaHeader>
        <CredenzaFooter>
          <CredenzaCancel
            onClick={() => {
              playClick();
              onDiscard();
            }}
          >
            Discard
          </CredenzaCancel>
          <CredenzaAction
            onClick={() => {
              playSuccess();
              onRecover();
            }}
          >
            Recover
          </CredenzaAction>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}
