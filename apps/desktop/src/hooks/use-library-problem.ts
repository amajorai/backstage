import { toast } from "@yusufceng1z/ding-react";
import { useEffect } from "react";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { useRecordingsStore } from "@/stores/use-recordings-store";

/** Says that the library could not be read or saved, until the user closes it. */
export function reportLibraryProblem(problem: string | null) {
  if (!problem) {
    return;
  }
  toast.error("Your library could not be read or saved", {
    id: "library-problem",
    description: `Your last changes may be missing after a restart. Export what you need, then restart Backstage. (${problem})`,
    duration: 0,
  });
}

/** Shows a message when the gallery or the recordings meet a database error. */
export function useLibraryProblem() {
  const gallery = useGalleryStore((s) => s.dbError);
  const recordings = useRecordingsStore((s) => s.dbError);
  const problem = gallery ?? recordings;
  useEffect(() => reportLibraryProblem(problem), [problem]);
}
