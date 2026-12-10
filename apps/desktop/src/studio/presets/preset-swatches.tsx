import { convertFileSrc } from "@tauri-apps/api/core";
import type { CSSProperties, ReactNode } from "react";
import { CaptionStylePreview } from "@/studio/components/caption-style-preview";
import type { CaptionStyle } from "@/studio/presets/caption-style";
import type { LayoutLook } from "@/studio/presets/layout-look";
import {
  layoutSwatchGeometry,
  type SwatchBox,
  swatchBackground,
} from "@/studio/presets/layout-swatch";

const SWATCH_WIDTH = 52;
const SWATCH_HEIGHT = 34;

const boxStyle = (box: SwatchBox): CSSProperties => ({
  left: box.x,
  top: box.y,
  width: box.width,
  height: box.height,
  borderRadius: box.radius,
});

const Slot = ({ children }: { children: ReactNode }) => (
  <span
    className="flex items-center justify-center"
    style={{ width: SWATCH_WIDTH, height: SWATCH_HEIGHT }}
  >
    {children}
  </span>
);

/** The preset's frame in miniature: background, video, corners, shadow and camera. */
export const LayoutSwatch = ({ look }: { look: LayoutLook }) => {
  const geometry = layoutSwatchGeometry(look, SWATCH_WIDTH, SWATCH_HEIGHT);
  const { background } = look.frame;
  // Preset images live in the app's data folder, always as absolute paths.
  const imageUrl =
    background.type === "image" ? convertFileSrc(background.path) : null;
  return (
    <Slot>
      <span
        className="relative overflow-hidden rounded-[3px] border border-foreground/10"
        style={{
          width: geometry.width,
          height: geometry.height,
          background: swatchBackground(background, imageUrl),
        }}
      >
        <span
          className="absolute bg-[linear-gradient(160deg,#f4f4f5_0%,#d4d4d8_100%)]"
          style={{
            ...boxStyle(geometry.video),
            boxShadow:
              geometry.shadow > 0
                ? `0 1px 3px rgb(0 0 0 / ${Math.round(geometry.shadow * 60)}%)`
                : undefined,
          }}
        >
          <span className="absolute top-[22%] left-[12%] h-[10%] w-[46%] rounded-[1px] bg-zinc-400/70" />
          <span className="absolute top-[42%] left-[12%] h-[8%] w-[30%] rounded-[1px] bg-zinc-400/50" />
        </span>
        {geometry.camera ? (
          <span
            className="absolute border border-white/80 bg-[linear-gradient(160deg,#f59e7a,#b45343)]"
            style={boxStyle(geometry.camera)}
          />
        ) : null}
      </span>
    </Slot>
  );
};

/** Sample words for a caption style swatch: short enough for two lines. */
const SWATCH_WORDS = ["It", "just", "pops"] as const;
/**
 * Drawn as a slightly bigger pretend video shown at the swatch's size, so the
 * smallest caption font still leaves room for the words.
 */
const SWATCH_DRAW_SCALE = 1.25;

/** The caption style itself, drawn on sample words; it plays on hover. */
export const CaptionStyleSwatch = ({ style }: { style: CaptionStyle }) => (
  <Slot>
    <CaptionStylePreview
      className="rounded-[3px] border border-foreground/10"
      cssHeight={SWATCH_HEIGHT}
      cssWidth={SWATCH_WIDTH}
      height={Math.round(SWATCH_HEIGHT * SWATCH_DRAW_SCALE)}
      hoverRoot="row"
      look={style}
      width={Math.round(SWATCH_WIDTH * SWATCH_DRAW_SCALE)}
      words={SWATCH_WORDS}
    />
  </Slot>
);
