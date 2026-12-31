// The question before a tab closes with work that is not saved.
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
import { click as playClick } from "@/lib/sounds";
import {
  discardAndClose,
  keepTabsOpen,
  useCloseQuestion,
} from "@/stores/tab-close";

export function CloseQuestionDialog() {
  const question = useCloseQuestion((state) => state.question);
  const open = useCloseQuestion((state) => state.open);
  return (
    <Credenza
      onOpenChange={(next) => {
        if (!next) {
          keepTabsOpen();
        }
      }}
      open={open}
      variant="alert"
    >
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle className="break-words">
            {question?.title}
          </CredenzaTitle>
          <CredenzaDescription className="break-words">
            {question?.description}
          </CredenzaDescription>
        </CredenzaHeader>
        <CredenzaFooter>
          <CredenzaCancel onClick={() => playClick()}>
            {question?.keepLabel}
          </CredenzaCancel>
          <CredenzaAction
            onClick={() => {
              playClick();
              discardAndClose();
            }}
          >
            {question?.discardLabel}
          </CredenzaAction>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}
