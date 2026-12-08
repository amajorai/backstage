import {
  GridFooter,
  GridItem,
  GridList,
} from "@/components/gallery/VirtuosoGridComponents";
import { RecordingsShelf } from "@/studio/components/recordings-shelf";

/** What the top of the gallery's scroll area needs to know. */
export interface GalleryGridContext {
  /** The folder bar floats over the top of the grid. */
  hasFolders: boolean;
  hasRecordings: boolean;
  /** The search text, which also filters the recordings. */
  query: string;
}

/**
 * The top of the gallery's scroll area: room for the floating header, the
 * recordings row, then room for the folder bar. The recordings scroll away
 * with the projects, so the whole page slides under the header.
 */
function GalleryGridHeader({ context }: { context?: GalleryGridContext }) {
  const hasFolders = context?.hasFolders ?? false;
  const hasRecordings = context?.hasRecordings ?? false;
  return (
    <>
      <div className="bs-header-spacer" />
      <RecordingsShelf
        className={hasFolders ? "mt-12" : undefined}
        query={context?.query ?? ""}
      />
      <div className={hasFolders && !hasRecordings ? "h-14" : "h-4"} />
    </>
  );
}

/** Defined once, outside any component, so the grid never remounts. */
export const galleryGridComponents = {
  List: GridList,
  Item: GridItem,
  Footer: GridFooter,
  Header: GalleryGridHeader,
};
