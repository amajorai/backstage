import { toast } from "@yusufceng1z/ding-react";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { useAfterStart } from "@/hooks/use-after-start";
import { loadOnce } from "@/lib/load-once";
import { logger } from "@/lib/logger";

interface DialogProps {
  onOpenChange: (open: boolean) => void;
  open: boolean;
}

/**
 * A dialog whose code is not part of the start of the app. It loads in the
 * first quiet moment after the first screen, or at once when it is opened
 * before that, and stays mounted from then on. It comes in closed and opens
 * right after, so it opens with the same animation as ever.
 */
export const deferredDialog = <Props extends DialogProps>(
  load: () => Promise<ComponentType<Props>>
): ComponentType<Props> => {
  const code = loadOnce(load);

  return function DeferredDialog(props: Props) {
    const { open, onOpenChange } = props;
    const wanted = useAfterStart() || open;
    const [Dialog, setDialog] = useState(() => code.current());
    const [mounted, setMounted] = useState(Dialog !== null);
    const onOpenChangeRef = useRef(onOpenChange);
    onOpenChangeRef.current = onOpenChange;

    useEffect(() => {
      if (Dialog || !wanted) {
        return;
      }
      let live = true;
      code.load().then(
        (loaded) => {
          if (live) {
            setDialog(() => loaded);
          }
        },
        (error: unknown) => {
          logger.warn({ err: error }, "[DeferredDialog] did not load");
          // Nobody is waiting for a dialog that is closed. Another press asks
          // again, but a browser remembers a file that failed until a reload.
          if (live && open) {
            toast.error(
              "This window did not load. Reload Backstage to try again."
            );
            onOpenChangeRef.current(false);
          }
        }
      );
      return () => {
        live = false;
      };
    }, [Dialog, wanted, open]);

    useEffect(() => {
      if (Dialog) {
        setMounted(true);
      }
    }, [Dialog]);

    return Dialog ? <Dialog {...props} open={open && mounted} /> : null;
  };
};
