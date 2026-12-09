import { convertFileSrc } from "@tauri-apps/api/core";
import type { CSSProperties, ReactNode } from "react";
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

const CAPTION_ALIGN: Record<CaptionStyle["position"], string> = {
  top: "flex-start",
  middle: "center",
  bottom: "flex-end",
};

/** A video frame with a caption plate placed and sized like the style's. */
export const CaptionStyleSwatch = ({ style }: { style: CaptionStyle }) => {
  // Size is a fraction of the video's short side, as in the compositor: the
  // plate's height follows it, its width follows the words per line.
  const plateHeight = Math.max(4, Math.round(style.size * SWATCH_HEIGHT * 1.8));
  const plateWidth = Math.min(46, 12 + style.maxWordsPerLine * 4);
  return (
    <Slot>
      <span
        className="flex h-full w-full flex-col items-center rounded-[3px] border border-foreground/10 bg-[linear-gradient(160deg,#f4f4f5_0%,#a1a1aa_100%)] px-1 py-1.5"
        style={{ justifyContent: CAPTION_ALIGN[style.position] }}
      >
        <span
          className="flex items-center justify-center rounded-[2px] bg-black/65 px-[3px]"
          style={{ width: plateWidth, height: plateHeight }}
        >
          <span className="block h-[42%] w-full rounded-[1px] bg-white" />
        </span>
      </span>
    </Slot>
  );
};
