// The message that an export failed. An error stays on screen until it is
// closed, so the next export, or a change of format, takes the old one away.
import { toast } from "@yusufceng1z/ding-react";
import { messageOf } from "@/lib/error-message";

/** The message of the last failed export. */
let lastFailure: string | null = null;

/** Says that an export failed and why, in its running message if it has one. */
export function showExportFailure(
  title: string,
  error: unknown,
  toastId?: string
): void {
  lastFailure = toast.error(title, {
    description: messageOf(error),
    id: toastId,
  });
}

/** Closes the message of the last failed export; every other one stays. */
export function clearExportFailure(): void {
  if (lastFailure !== null) {
    toast.dismiss(lastFailure);
    lastFailure = null;
  }
}
