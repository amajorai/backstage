import { openUrl } from "@tauri-apps/plugin-opener";
import { Command } from "cmdk";
import { Loader2Icon, SearchIcon } from "lucide-react";
import { YOUTUBE_VALUE_PREFIX } from "./command-filter";
import type { RunCommand } from "./palette-commands";
import {
  MUTED_ROW_CLASS,
  PaletteGroup,
  PaletteItem,
  PaletteSeparator,
  RowHint,
} from "./palette-items";
import { useYoutubeSearch } from "./use-youtube-search";

/** YouTube results for the query; selecting one opens it in the browser. */
export function YoutubeGroup({
  apiKey,
  search,
  run,
}: {
  apiKey: string;
  search: string;
  run: RunCommand;
}) {
  const { results, loading } = useYoutubeSearch(apiKey, search);
  if (!(loading || results.length > 0)) return null;

  return (
    <>
      <PaletteSeparator />
      <PaletteGroup heading="YouTube">
        {loading ? (
          <Command.Item className={MUTED_ROW_CLASS} disabled value="yt-loading">
            <Loader2Icon className="size-4 animate-spin" />
            Searching YouTube...
          </Command.Item>
        ) : (
          results.map((video) => (
            <PaletteItem
              command={{
                value: `${YOUTUBE_VALUE_PREFIX}${video.id}`,
                label: video.title,
                icon: <SearchIcon />,
                keywords: ["youtube", "video", "watch"],
                onSelect: () =>
                  run(() => {
                    openUrl(
                      `https://www.youtube.com/watch?v=${video.id}`
                    ).catch(() => {});
                  }),
                suffix: <RowHint>{video.channelTitle}</RowHint>,
              }}
              key={video.id}
            />
          ))
        )}
      </PaletteGroup>
    </>
  );
}
