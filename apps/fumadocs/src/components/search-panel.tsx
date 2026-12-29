"use client";

import { useDocsSearch } from "fumadocs-core/search/client";
import { fetchClient } from "fumadocs-core/search/client/fetch";
import {
  SearchDialog,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogOverlay,
  type SharedProps,
} from "fumadocs-ui/components/dialog/search";
import { useState } from "react";

/**
 * Fumadocs' search dialog with names on its box and its result list, so
 * phone-drawers.css can turn it into a bottom drawer on a phone: the search
 * row stays at the top of the drawer and the results scroll under it. On
 * an iPad or a wider window it is Fumadocs' own centred dialog.
 *
 * It brings a Markdown parser for the results, so pages load it on demand:
 * use DocsSearchDialog (search-dialog.tsx).
 */
export function SearchPanel({ open, onOpenChange }: SharedProps) {
  const [client] = useState(() => fetchClient({ api: "/api/search" }));
  const { search, setSearch, query } = useDocsSearch({ client });

  return (
    <SearchDialog
      isLoading={query.isLoading}
      onOpenChange={onOpenChange}
      onSearchChange={setSearch}
      open={open}
      search={search}
    >
      <SearchDialogOverlay />
      <SearchDialogContent className="bs-search">
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        <SearchDialogList
          className="bs-search-list"
          items={query.data === "empty" ? null : query.data}
        />
      </SearchDialogContent>
    </SearchDialog>
  );
}
