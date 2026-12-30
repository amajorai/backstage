import { toast } from "@yusufceng1z/ding-react";
import { unsupportedDropMessage } from "@/studio/lib/import-video";

/** Names the images that could not be added. Says nothing when all were. */
export function reportNotAdded(names: readonly string[]) {
  const description = unsupportedDropMessage(names);
  if (description) {
    toast.error("Some images could not be added", { description });
  }
}
