"use client";

import dynamic from "next/dynamic";

/**
 * The anatomy screenshot, in a chunk of its own: only a page that shows one
 * loads the full-screen viewer. The server draws it as always. Next splits a
 * part off only when a client file asks for it, hence this one.
 */
export const AnatomyShot = dynamic(() =>
  import("./anatomy-shot").then((m) => m.AnatomyShot)
);
