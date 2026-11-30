import { Command } from "cmdk";
import { ChevronDownIcon, FileImageIcon, FolderIcon } from "lucide-react";
import { useState } from "react";
import { useGalleryStore } from "@/stores/use-gallery-store";
import { useTabsStore } from "@/stores/use-tabs-store";
import type { RunCommand } from "./palette-commands";
import {
  MUTED_ROW_CLASS,
  PaletteGroup,
  PaletteItem,
  PaletteSeparator,
} from "./palette-items";

const PROJECTS_PAGE_SIZE = 8;

/**
 * Gallery projects, paged by 8 while the query is empty and all of them
 * while searching. A new query starts again at the first page.
 */
export function ProjectsGroup({
  search,
  run,
}: {
  search: string;
  run: RunCommand;
}) {
  const thumbnails = useGalleryStore((s) => s.thumbnails);
  const openTab = useTabsStore((s) => s.openTab);
  const [paging, setPaging] = useState({ search, page: 1 });
  if (paging.search !== search) {
    // Any query change, including back to an earlier one, starts at page 1.
    setPaging({ search, page: 1 });
  }
  const page = paging.search === search ? paging.page : 1;

  if (thumbnails.length === 0) return null;

  const shownCount = page * PROJECTS_PAGE_SIZE;
  const isSearching = search.trim().length > 0;
  const visible = isSearching ? thumbnails : thumbnails.slice(0, shownCount);
  const remaining = thumbnails.length - shownCount;

  return (
    <>
      <PaletteSeparator />
      <PaletteGroup heading="Projects">
        {visible.map((t) => (
          <PaletteItem
            command={{
              value: `project-${t.id}-${t.name}`,
              label: t.name,
              icon: <FileImageIcon />,
              keywords: ["open", "edit", "project"],
              onSelect: () => run(() => openTab(t)),
              suffix: t.folderId ? (
                <FolderIcon className="size-3 text-muted-foreground" />
              ) : undefined,
            }}
            key={t.id}
          />
        ))}
        {!isSearching && remaining > 0 && (
          <Command.Item
            className={`mt-0.5 select-none outline-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground ${MUTED_ROW_CLASS}`}
            onSelect={() => setPaging({ search, page: page + 1 })}
            value="load-more-projects"
          >
            <ChevronDownIcon className="size-4 shrink-0" />
            <span>
              Show {Math.min(PROJECTS_PAGE_SIZE, remaining)} more projects
            </span>
            <span className="ml-auto text-xs">
              {shownCount} of {thumbnails.length}
            </span>
          </Command.Item>
        )}
      </PaletteGroup>
    </>
  );
}
