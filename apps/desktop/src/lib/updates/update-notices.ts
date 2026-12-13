// The few things the update flow says to the user, all with the app's own
// toasts (Ding). The automatic flow says nothing until an update is ready;
// a manual check always gets an answer.

import { getVersion } from "@tauri-apps/api/app";
import { toast } from "@yusufceng1z/ding-react";
import type { ManualAnswer } from "@/lib/updates/update-machine";
import { useUpdateStore } from "@/lib/updates/update-store";

const READY_TOAST_ID = "update-ready";

const ready = (version: string, duration: number, restart: () => void) => {
  toast.info("Update ready", {
    id: READY_TOAST_ID,
    description: `Backstage ${version} is ready. Restart to update.`,
    duration,
    action: { label: "Restart", onClick: restart },
  });
};

const upToDate = async () => {
  // A manual offer (a beta, or a release inside an ended update window)
  // was just shown; "up to date" would contradict it.
  if (useUpdateStore.getState().manualUpdate) {
    return;
  }
  const version = await getVersion().catch(() => null);
  toast.success("You're up to date", {
    description: version ? `Version ${version} is the latest.` : undefined,
  });
};

const answer = (
  kind: ManualAnswer,
  actions: { restart: () => void; retry: () => void }
) => {
  switch (kind) {
    case "upToDate":
      upToDate().catch(() => undefined);
      return;
    case "downloading":
      toast.info("Downloading update", {
        description:
          "The update downloads in the background. You can keep working.",
      });
      return;
    case "ready": {
      const { phase } = useUpdateStore.getState();
      const version =
        phase.status === "ready" ||
        phase.status === "deferred" ||
        phase.status === "installing"
          ? phase.version
          : "";
      ready(version, 10_000, actions.restart);
      return;
    }
    case "error":
      toast.error("Could not check for updates", {
        description:
          "Backstage could not reach the update server. Check your connection and try again.",
        action: { label: "Retry", onClick: actions.retry },
      });
      return;
    default:
      return;
  }
};

const saveFailed = () => {
  toast.error("Not restarted", {
    description:
      "Some work could not be saved, so Backstage did not restart. Save it and restart to update.",
  });
};

const installFailed = (restart: () => void) => {
  toast.error("Update failed", {
    description: "The update could not be installed. You can try again.",
    action: { label: "Restart", onClick: restart },
  });
};

/** The prompt goes once the user acted on the update. */
const dismissReady = () => {
  toast.dismiss(READY_TOAST_ID);
};

export const notify = {
  ready,
  dismissReady,
  answer,
  saveFailed,
  installFailed,
};
