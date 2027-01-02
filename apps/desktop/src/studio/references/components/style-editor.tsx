// Everything in a style: its parts, where they were seen, and their values.
// A part can be taken over from another style, also one it does not have.

import { useEditStylesStore } from "@/studio/presets/edit-style/edit-style-store";
import { stylesWithPart, takePart } from "@/studio/presets/edit-style/mix";
import {
  type EditStyle,
  STYLE_PART_KEYS,
  type StylePart,
  type StylePartKey,
} from "@/studio/presets/edit-style/types";
import { CaptionFields } from "@/studio/references/components/caption-fields";
import { LayoutFields } from "@/studio/references/components/layout-fields";
import { PaceFields } from "@/studio/references/components/pace-fields";
import { SoundFields } from "@/studio/references/components/sound-fields";
import { StylePartSection } from "@/studio/references/components/style-part-section";
import {
  allPartsOf,
  describePart,
  PART_TITLES,
} from "@/studio/references/components/style-words";
import { TakePartMenu } from "@/studio/references/components/take-part-menu";
import { ThumbnailFields } from "@/studio/references/components/thumbnail-fields";
import { TitleFields } from "@/studio/references/components/title-fields";
import { ZoomFields } from "@/studio/references/components/zoom-fields";

interface StyleEditorProps {
  styleId: string;
  style: EditStyle;
  /** The list cannot be written. */
  locked: boolean;
  onChange: (recipe: (style: EditStyle) => EditStyle) => void;
}

/** The part with other values, marked as set by the user. */
const patched = <T extends object>(
  part: StylePart<T> | null | undefined,
  patch: Partial<T>
): StylePart<T> | null =>
  part ? { ...part, value: { ...part.value, ...patch }, changed: true } : null;

const switched = (
  style: EditStyle,
  part: StylePartKey,
  on: boolean
): EditStyle => {
  const current = style[part];
  return current ? { ...style, [part]: { ...current, on } } : style;
};

const PartFields = ({
  part,
  style,
  onChange,
}: Pick<StyleEditorProps, "style" | "onChange"> & { part: StylePartKey }) => {
  const { pace, captions, layout, titles, zooms, sound, thumbnail } = style;
  if (part === "pace" && pace) {
    return (
      <PaceFields
        onChange={(patch) =>
          onChange((now) => ({ ...now, pace: patched(now.pace, patch) }))
        }
        value={pace.value}
      />
    );
  }
  if (part === "captions" && captions) {
    return (
      <CaptionFields
        onChange={(patch) =>
          onChange((now) => ({
            ...now,
            captions: patched(now.captions, patch),
          }))
        }
        value={captions.value}
      />
    );
  }
  if (part === "layout" && layout) {
    return (
      <LayoutFields
        onChange={(patch) =>
          onChange((now) => ({ ...now, layout: patched(now.layout, patch) }))
        }
        value={layout.value}
      />
    );
  }
  if (part === "titles" && titles) {
    return (
      <TitleFields
        onChange={(patch) =>
          onChange((now) => ({ ...now, titles: patched(now.titles, patch) }))
        }
        value={titles.value}
      />
    );
  }
  if (part === "zooms" && zooms) {
    return (
      <ZoomFields
        onChange={(patch) =>
          onChange((now) => ({ ...now, zooms: patched(now.zooms, patch) }))
        }
        value={zooms.value}
      />
    );
  }
  if (part === "sound" && sound) {
    return (
      <SoundFields
        onChange={(patch) =>
          onChange((now) => ({ ...now, sound: patched(now.sound, patch) }))
        }
        value={sound.value}
      />
    );
  }
  if (part === "thumbnail" && thumbnail) {
    return (
      <ThumbnailFields
        onChange={(patch) =>
          onChange((now) => ({
            ...now,
            thumbnail: patched(now.thumbnail, patch),
          }))
        }
        value={thumbnail.value}
      />
    );
  }
  return null;
};

export const StyleEditor = ({
  styleId,
  style,
  locked,
  onChange,
}: StyleEditorProps) => {
  const styles = useEditStylesStore((state) => state.presets);

  const takeMenu = (part: StylePartKey) => {
    const sources = locked ? [] : stylesWithPart(styles, part, styleId);
    return sources.length > 0 ? (
      <TakePartMenu
        onTake={(from) => onChange((now) => takePart(now, part, from))}
        part={part}
        sources={sources}
      />
    ) : null;
  };

  return (
    <div className="@container divide-y divide-border px-2">
      {allPartsOf(style).map((part) => (
        <StylePartSection
          evidence={style[part]?.evidence ?? []}
          key={part}
          locked={locked}
          on={style[part]?.on ?? false}
          onToggle={(on) => onChange((now) => switched(now, part, on))}
          summary={describePart(style, part) ?? ""}
          take={takeMenu(part)}
          title={PART_TITLES[part]}
        >
          <PartFields onChange={onChange} part={part} style={style} />
        </StylePartSection>
      ))}
      {STYLE_PART_KEYS.filter((part) => !style[part]).map((part) => {
        const menu = takeMenu(part);
        return menu ? (
          <section
            aria-label={PART_TITLES[part]}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3"
            key={part}
          >
            <p className="text-[13px] text-muted-foreground">
              <span className="font-medium text-foreground">
                {PART_TITLES[part]}
              </span>
              , not in this style
            </p>
            {menu}
          </section>
        ) : null;
      })}
    </div>
  );
};
