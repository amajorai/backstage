import { useEffect } from "react";
import {
  captureTextLayerStyle,
  describeTextLayerStyle,
  type TextLayerStyle,
  textLayerStyleUpdate,
} from "@/components/editor/text-properties/text-style";
import { useTextStylePresetsStore } from "@/components/editor/text-properties/text-style-presets-store";
import { PresetList } from "@/components/presets/preset-list";
import { click as playClick } from "@/lib/sounds";
import type { Layer, TextLayer } from "@/stores/use-editor-store";

/** Size of the "Ag" in a swatch; the style's other sizes scale with it. */
const SWATCH_FONT_PX = 17;

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** True for a light colour, so the swatch puts it on a dark backdrop. */
const isLight = (color: string): boolean => {
  if (!HEX.test(color)) {
    return color.toLowerCase() === "white";
  }
  const hex =
    color.length === 4
      ? [...color.slice(1)].map((digit) => digit + digit).join("")
      : color.slice(1);
  const [r, g, b] = [0, 2, 4].map((at) =>
    Number.parseInt(hex.slice(at, at + 2), 16)
  );
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
};

const TextStyleSwatch = ({ style }: { style: TextLayerStyle }) => {
  const scale = SWATCH_FONT_PX / Math.max(1, style.fontSize);
  const shadows: string[] = [];
  if (style.shadowColor && style.shadowBlur > 0) {
    shadows.push(
      `${style.shadowOffsetX * scale}px ${style.shadowOffsetY * scale}px ${style.shadowBlur * scale}px ${style.shadowColor}`
    );
  }
  if (style.glowColor && style.glowSize > 0) {
    shadows.push(
      `0 0 ${Math.max(1, style.glowSize * scale)}px ${style.glowColor}`
    );
  }
  const plate = style.backgroundColor || null;
  const outlined = Boolean(style.stroke) && style.strokeWidth > 0;
  // The backdrop contrasts with the outermost colour: the plate, else the
  // outline, else the fill.
  const outer = outlined ? style.stroke : style.fill;
  const backdropDark = plate ? !isLight(plate) : isLight(outer);
  return (
    <span
      className={`flex h-[34px] w-[52px] items-center justify-center overflow-hidden rounded-[3px] border border-foreground/10 ${
        backdropDark ? "bg-zinc-800" : "bg-zinc-100"
      }`}
    >
      <span
        className="leading-none"
        style={{
          fontFamily: `"${style.fontFamily}", sans-serif`,
          fontSize: SWATCH_FONT_PX,
          fontWeight: style.fontStyle.includes("bold") ? 700 : 400,
          fontStyle: style.fontStyle.includes("italic") ? "italic" : "normal",
          textDecoration: style.textDecoration || undefined,
          color: style.fill,
          // Drawn under the fill, so a thin "Ag" stays readable at this size.
          WebkitTextStroke: outlined
            ? `${Math.min(3, Math.max(1, style.strokeWidth * scale * 2))}px ${style.stroke}`
            : undefined,
          paintOrder: outlined ? "stroke fill" : undefined,
          textShadow: shadows.length > 0 ? shadows.join(", ") : undefined,
          letterSpacing: style.letterSpacing * scale,
          background: plate ?? undefined,
          padding: plate
            ? `${style.backgroundPadding * scale}px ${style.backgroundPadding * scale * 1.5}px`
            : undefined,
          borderRadius: plate
            ? style.backgroundCornerRadius * scale
            : undefined,
        }}
      >
        Ag
      </span>
    </span>
  );
};

interface TextStylePresetsProps {
  /** The layer the panel shows; with several selected, the first one. */
  layer: TextLayer;
  /** The panel's update: applies to every selected text layer, one undo step. */
  onUpdate: (updates: Partial<Layer>) => void;
}

/** Saved text styles of the image editor, shared by every document. */
export const TextStylePresets = ({
  layer,
  onUpdate,
}: TextStylePresetsProps) => {
  const store = useTextStylePresetsStore();

  useEffect(() => {
    store.load().catch(() => undefined);
  }, [store.load]);

  return (
    <PresetList
      describe={describeTextLayerStyle}
      kindLabel="text style"
      loaded={store.loaded}
      lock={store.lock}
      nameBase="Text style"
      onApply={(preset) => {
        onUpdate(textLayerStyleUpdate(preset.value));
        playClick();
      }}
      onDelete={async (preset) => {
        await store.remove(preset.id);
      }}
      onRename={(preset, name) => store.rename(preset.id, name)}
      onSave={async (name) => {
        await store.add(name, captureTextLayerStyle(layer));
      }}
      onUpdate={async (preset) => {
        await store.replaceValue(preset.id, captureTextLayerStyle(layer));
      }}
      presets={store.presets}
      renderSwatch={(style) => <TextStyleSwatch style={style} />}
      title="Text styles"
    />
  );
};
