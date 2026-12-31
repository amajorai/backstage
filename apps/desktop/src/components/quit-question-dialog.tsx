import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaCancel,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { click } from "@/lib/sounds";
import {
  keepWorking,
  quitAnyway,
  useQuitQuestion,
} from "@/lib/updates/quit-question";

/** Asked when the user quits while an export or another job runs. */
export function QuitQuestionDialog() {
  const job = useQuitQuestion((s) => s.job);

  return (
    <Credenza
      onOpenChange={(open) => {
        if (!open) {
          keepWorking();
        }
      }}
      open={job !== null}
      variant="alert"
    >
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle>Still working</CredenzaTitle>
          <CredenzaDescription>
            {`${job ?? "A job"} is still running. If you quit now, it stops and is not finished.`}
          </CredenzaDescription>
        </CredenzaHeader>
        <CredenzaFooter>
          <CredenzaCancel onClick={() => click()}>Keep working</CredenzaCancel>
          <Button
            onClick={() => {
              click();
              quitAnyway();
            }}
            variant="destructive"
          >
            Quit anyway
          </Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}
