// The way into the session demo (`collab/demo/`), in dev builds only.
//
// `import.meta.env.DEV` is replaced by `false` in production builds, so the
// branch below and the dynamic import in it are dropped: the demo, its
// in-memory network and the second editor never reach a production bundle.

import { type ComponentType, lazy } from "react";
import type { CollabDemoProps } from "@/collab/demo/CollabDemo";
import { isCollabFeatureEnabled } from "@/collab/feature";

/** The demo component, or null in production builds. */
export const CollabDemoView: ComponentType<CollabDemoProps> | null = import.meta
  .env.DEV
  ? lazy(() =>
      import("@/collab/demo/CollabDemo").then((module) => ({
        default: module.CollabDemo,
      }))
    )
  : null;

/** True in a dev build with the collaboration switch on. */
export const isCollabDemoAvailable = (): boolean =>
  CollabDemoView !== null && isCollabFeatureEnabled();
