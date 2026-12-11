import { useEffect, useRef } from "react";
import { drawTitleStill } from "@/studio/lib/compositor-text";
import { loadTitleStyleFonts } from "@/studio/lib/title-fonts";
import { type TitleStyle, titleFromStyle } from "@/studio/presets/title-style";

/** Size of the preview (CSS px): a 16:9 frame. */
const SWATCH_WIDTH = 176;
const SWATCH_HEIGHT = 99;

/** A dim frame behind the title, so light and dark designs both read. */
const paintFrame = (context: CanvasRenderingContext2D): void => {
  const gradient = context.createLinearGradient(
    0,
    0,
    SWATCH_WIDTH,
    SWATCH_HEIGHT
  );
  gradient.addColorStop(0, "#334155");
  gradient.addColorStop(1, "#64748b");
  context.fillStyle = gradient;
  context.fillRect(0, 0, SWATCH_WIDTH, SWATCH_HEIGHT);
};

interface TitleSwatchProps {
  look: TitleStyle;
}

/**
 * A small frame with the title drawn in the look, by the compositor's own
 * title drawing, so the preview matches the video.
 */
export const TitleSwatch = ({ look }: TitleSwatchProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    const paint = () => {
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (!(canvas && context) || cancelled) {
        return;
      }
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(SWATCH_WIDTH * ratio);
      canvas.height = Math.round(SWATCH_HEIGHT * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      paintFrame(context);
      drawTitleStill(context, titleFromStyle(look, "swatch", 0, 1000), {
        outputWidth: SWATCH_WIDTH,
        outputHeight: SWATCH_HEIGHT,
      });
    };
    paint();
    loadTitleStyleFonts([{ ...look.style, content: look.sample }])
      .then(paint)
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [look]);

  return (
    <canvas
      className="block h-auto w-full rounded-md"
      ref={canvasRef}
      style={{ aspectRatio: `${SWATCH_WIDTH} / ${SWATCH_HEIGHT}` }}
    />
  );
};
