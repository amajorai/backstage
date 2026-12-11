import { useEffect } from "react";
import { TitleSwatch } from "@/studio/components/title-swatch";
import { BUILT_IN_TITLES } from "@/studio/presets/built-in-titles";
import { useTitleStylePresetsStore } from "@/studio/presets/studio-preset-stores";
import type { TitleStyle } from "@/studio/presets/title-style";

interface GalleryCard {
  key: string;
  name: string;
  look: TitleStyle;
}

interface TitlePresetGalleryProps {
  /** What a click does, for the accessible names: "Add" or "Apply". */
  verb: string;
  onPick: (look: TitleStyle, name: string) => void;
}

/**
 * The title designs to pick from: the built-in ones, then the user's saved
 * title presets, each drawn as a small preview.
 */
export const TitlePresetGallery = ({
  verb,
  onPick,
}: TitlePresetGalleryProps) => {
  const saved = useTitleStylePresetsStore((state) => state.presets);
  const load = useTitleStylePresetsStore((state) => state.load);

  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  const cards: GalleryCard[] = [
    ...BUILT_IN_TITLES.map((title) => ({
      key: `built-in-${title.id}`,
      name: title.name,
      look: title.look,
    })),
    ...saved.map((preset) => ({
      key: `saved-${preset.id}`,
      name: preset.name,
      look: preset.value,
    })),
  ];

  return (
    <ul aria-label="Title presets" className="grid grid-cols-2 gap-2">
      {cards.map((card) => (
        <li key={card.key}>
          <button
            aria-label={`${verb} ${card.name} title`}
            className="flex w-full flex-col gap-1 rounded-lg p-1 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
            data-title-preset={card.key}
            onClick={() => onPick(card.look, card.name)}
            type="button"
          >
            <TitleSwatch look={card.look} />
            <span className="truncate px-0.5 font-medium text-[11px]">
              {card.name}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
};
