// Asks the image model for one or more pictures and shows each one as it comes.
import { toast } from "@yusufceng1z/ding-react";
import { useState } from "react";
import { generateFeatureImage } from "@/lib/ai-providers/images";
import { base64ToDataUrl } from "@/lib/gemini-image";
import type { GeneratedImage } from "@/lib/image-generation";
import { useRunningJob } from "@/lib/updates/running-jobs";

interface GenerationRequest {
  count: number;
  inputImages: string[];
  model: { modelId: string; providerId: string };
  prompt: string;
}

export function useImageGeneration() {
  const [images, setImages] = useState<GeneratedImage[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  useRunningJob(isGenerating, "An image generation");

  /** Returns the pictures that were made, in order. */
  const generate = async ({
    count,
    inputImages,
    model,
    prompt,
  }: GenerationRequest): Promise<string[]> => {
    setIsGenerating(true);
    setError(null);
    setImages([]);
    setProgress({ current: 0, total: count });

    let made: GeneratedImage[] = [];
    const makeOne = async (index: number) => {
      try {
        const { imageBase64, mimeType } = await generateFeatureImage({
          prompt,
          inputImages: inputImages.length > 0 ? inputImages : undefined,
          model,
        });
        const url = base64ToDataUrl(imageBase64, mimeType);
        made = [...made, { url, index }].sort((a, b) => a.index - b.index);
        setProgress((p) => ({ ...p, current: p.current + 1 }));
        setImages(made);
      } catch (err) {
        console.error(`Generation ${index + 1} failed:`, err);
      }
    };
    await Promise.all(Array.from({ length: count }, (_, i) => makeOne(i)));

    setIsGenerating(false);
    const failed = count - made.length;
    if (made.length > 0) {
      toast.success(
        `Generated ${made.length} image${made.length > 1 ? "s" : ""}`
      );
    } else {
      setError("All generations failed. Please try again.");
    }
    if (failed > 0) {
      toast.error(`${failed} generation${failed > 1 ? "s" : ""} failed`);
    }
    return made.map((image) => image.url);
  };

  return { error, generate, images, isGenerating, progress, setError };
}
