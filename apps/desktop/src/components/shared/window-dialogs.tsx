import { DialogContainerContext } from "@repo/ui/dialog-container";
import { type ReactNode, useMemo, useState } from "react";

/**
 * A place for dialogs that belong to the whole window, as the one in
 * Settings. Without it a dialog mounts inside the page on screen, and it is
 * hidden together with that page when another tab opens, while the rest of
 * the window still waits for it to be closed.
 */
export const WindowDialogs = ({ children }: { children: ReactNode }) => {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const container = useMemo(() => ({ current: host }), [host]);
  return (
    <DialogContainerContext.Provider value={container}>
      <div data-dialog-container="window" ref={setHost} />
      {children}
    </DialogContainerContext.Provider>
  );
};
