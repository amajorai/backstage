import { deferredDialog } from "@/components/shared/deferred-dialog";

/**
 * The gallery's color background dialog. Its color picker is a large part of
 * the code the first screen has no use for, so it loads after it.
 */
export const DeferredColorBackgroundDialog = deferredDialog(() =>
  import("@/components/editor/AddColorBackgroundDialog").then(
    (m) => m.AddColorBackgroundDialog
  )
);
