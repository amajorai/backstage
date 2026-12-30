// Makes a rendered page 2 or 4 times larger with the upscaler.
import { toast } from "@yusufceng1z/ding-react";
import { loadImage } from "@/lib/load-image";

export interface UpscaleChoice {
  model: string;
  scale: 2 | 4;
}

export async function upscaleCanvas(
  canvas: HTMLCanvasElement,
  { model, scale }: UpscaleChoice,
  toastId: string
): Promise<HTMLCanvasElement> {
  toast.loading(`Upscaling ${scale}×…`, { duration: 0, id: toastId });
  const { downloadUpscaler, getUpscalerStatus, upscaleImage } = await import(
    "@/lib/upscale"
  );
  const status = await getUpscalerStatus();
  if (!status.available) {
    toast.loading("Downloading upscaler (first run only)…", {
      duration: 0,
      id: toastId,
    });
    await downloadUpscaler();
  }
  // x4plus models only run at 4×; pass 4 always and resize to 2× if needed
  const upscaled = await loadImage(
    await upscaleImage(canvas.toDataURL("image/png"), 4, model)
  );
  const shrink = 4 / scale;
  const result = document.createElement("canvas");
  result.width = Math.round(upscaled.naturalWidth / shrink);
  result.height = Math.round(upscaled.naturalHeight / shrink);
  result
    .getContext("2d")
    ?.drawImage(upscaled, 0, 0, result.width, result.height);
  return result;
}
