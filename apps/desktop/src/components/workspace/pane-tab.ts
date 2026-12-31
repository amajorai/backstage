import { createContext } from "react";

/** The tab of the pane around a component. Null outside the workspace. */
export const PaneTabContext = createContext<string | null>(null);
