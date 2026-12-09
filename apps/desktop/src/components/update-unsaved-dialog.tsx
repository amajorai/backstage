import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@repo/ui/alert-dialog";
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
    <AlertDialog
      onOpenChange={(open) => {
        if (!(open || saving)) {
          answerUnsaved("later");
        }
      }}
      open={version !== null}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {busy ? "Still working" : "You have unsaved changes"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {busy
              ? `${busy} is still running. Restart to update to Backstage ${version} when it is done.`
              : `Backstage restarts to update to ${version}. Save your work first, or restart later.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving} onClick={() => click()}>
            Later
          </AlertDialogCancel>
          {!busy && (
            <Button disabled={saving} onClick={saveAndRestart}>
              {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
              Save and restart
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
