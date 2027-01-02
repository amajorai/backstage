// Everything in a style: its parts, where they were seen, and their values.

import type {
  EditStyle,
  StylePart,
  StylePartKey,
} from "@/studio/presets/edit-style/types";
import { CaptionFields } from "@/studio/references/components/caption-fields";
import { LayoutFields } from "@/studio/references/components/layout-fields";
import { PaceFields } from "@/studio/references/components/pace-fields";
import { StylePartSection } from "@/studio/references/components/style-part-section";
import {
  describePart,
  PART_TITLES,
  partsOf,
} from "@/studio/references/components/style-words";
import { TitleFields } from "@/studio/references/components/title-fields";

interface StyleEditorProps {
  style: EditStyle;
  locked: boolean;
  onChange: (recipe: (style: EditStyle) => EditStyle) => void;
}

const patched = <T extends object>(
  part: StylePart<T> | null,
  patch: Partial<T>
): StylePart<T> | null =>
  part ? { ...part, value: { ...part.value, ...patch } } : null;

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
}: Omit<StyleEditorProps, "locked"> & { part: StylePartKey }) => {
  const { pace, captions, layout, titles } = style;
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
  return null;
};

export const StyleEditor = ({ style, locked, onChange }: StyleEditorProps) => (
  <div className="@container divide-y divide-border px-2">
    {partsOf(style).map((part) => (
      <StylePartSection
        evidence={style[part]?.evidence ?? []}
        key={part}
        locked={locked}
        on={style[part]?.on ?? false}
        onToggle={(on) => onChange((now) => switched(now, part, on))}
        summary={describePart(style, part) ?? ""}
        title={PART_TITLES[part]}
      >
        <PartFields onChange={onChange} part={part} style={style} />
      </StylePartSection>
    ))}
  </div>
);
