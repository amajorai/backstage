// Takes one part of a style from another style.

import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import { Replace } from "lucide-react";
import type { Preset } from "@/lib/presets/preset-collection";
import { click as playClick } from "@/lib/sounds";
import type {
  EditStyle,
  StylePartKey,
} from "@/studio/presets/edit-style/types";
import {
  describePart,
  PART_TITLES,
} from "@/studio/references/components/style-words";

interface TakePartMenuProps {
  part: StylePartKey;
  /** The other styles that have this part, at least one. */
  sources: readonly Preset<EditStyle>[];
  onTake: (from: EditStyle) => void;
}

export const TakePartMenu = ({ part, sources, onTake }: TakePartMenuProps) => (
  <DropDrawer>
    <DropDrawerTrigger
      aria-label={`${PART_TITLES[part]}: take from another style`}
      className="flex h-7 w-fit items-center gap-1.5 rounded-lg px-2 text-[13px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30"
      onClick={() => playClick()}
    >
      <Replace aria-hidden="true" className="size-3.5 shrink-0" />
      Take from another style
    </DropDrawerTrigger>
    <DropDrawerContent align="start" className="max-w-80">
      {sources.map(({ id, name, value }) => (
        <DropDrawerItem
          key={id}
          onClick={() => {
            playClick();
            onTake(value);
          }}
        >
          <span className="flex min-w-0 flex-col">
            <span className="truncate">{name}</span>
            <span className="truncate text-muted-foreground text-xs">
              {describePart(value, part)}
            </span>
          </span>
        </DropDrawerItem>
      ))}
    </DropDrawerContent>
  </DropDrawer>
);
