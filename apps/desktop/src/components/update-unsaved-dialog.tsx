import {
  Credenza,
  CredenzaCancel,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Button } from "@repo/ui/button";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { click } from "@/lib/sounds";
import { busyWith, saveAllUnsaved } from "@/lib/updates/unsaved-work";
import { answerUnsaved } from "@/lib/updates/update-runner";
import { useUpdateStore } from "@/lib/updates/update-store";

/**
 * Asked when the user restarts to update with unsaved work open. There is
 * no way to discard here: either every project is saved and the app
 * restarts, or nothing happens until later. A recording, export or AI job
 * that still runs only allows later.
 */
export function UpdateUnsavedDialog() {
  const version = useUpdateStore((s) => s.unsavedPrompt);
  const [saving, setSaving] = useState(false);
  const busy = version === null ? null : busyWith();

  const saveAndRestart = async () => {
    click();
    setSaving(true);
    try {
      answerUnsaved(await saveAllUnsaved());
    } finally {
      setSaving(false);
    }
  };

  return (
    <Credenza
      onOpenChange={(open) => {
        if (!(open || saving)) {
          answerUnsaved("later");
        }
      }}
      open={version !== null}
      variant="alert"
    >
      <CredenzaContent>
        <CredenzaHeader>
          <CredenzaTitle>
            {busy ? "Still working" : "You have unsaved changes"}
          </CredenzaTitle>
          <CredenzaDescription>
            {busy
              ? `${busy} is still running. Restart to update to Backstage ${version} when it is done.`
              : `Backstage restarts to update to ${version}. Save your work first, or restart later.`}
          </CredenzaDescription>
        </CredenzaHeader>
        <CredenzaFooter>
          <CredenzaCancel disabled={saving} onClick={() => click()}>
            Later
          </CredenzaCancel>
          {!busy && (
            <Button disabled={saving} onClick={saveAndRestart}>
              {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
              Save and restart
            </Button>
          )}
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}
