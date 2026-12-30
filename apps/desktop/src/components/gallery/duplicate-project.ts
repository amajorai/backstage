import { toast } from "@yusufceng1z/ding-react";
import { countLabel } from "@/lib/count-label";
import { useGalleryStore } from "@/stores/use-gallery-store";

/** Says that some projects got no copy, because their files are damaged. */
export function reportNotDuplicated(count: number) {
  if (count > 0) {
    toast.error(
      `${countLabel(count, "project")} could not be read, so there is no copy`
    );
  }
}

/** Duplicates one project and says how it went. */
export async function duplicateProject(id: string) {
  const copies = await useGalleryStore.getState().duplicateThumbnail(id);
  if (copies > 0) {
    toast.success("Thumbnail duplicated");
  } else {
    reportNotDuplicated(1);
  }
}
