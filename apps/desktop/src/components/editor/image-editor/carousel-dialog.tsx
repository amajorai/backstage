// Generate Carousel: what to make, and making it.
import { toast } from "@yusufceng1z/ding-react";
import { CarouselGeneratorDialog } from "@/components/editor/CarouselGeneratorDialog";
import type { RunEdit } from "@/components/editor/image-editor/use-ai-edits";
import type { CarouselGeneratorConfig } from "@/lib/ai-providers/carousel";
import { textNotReadyReason } from "@/lib/ai-providers/text";
import { canvasContext, generateCarousel } from "@/lib/carousel-layers";
import { useEditorStoreApi } from "@/stores/editor-store-context";

interface CarouselDialogProps {
  onOpenChange: (open: boolean) => void;
  open: boolean;
  run: RunEdit;
}

export function CarouselDialog({
  onOpenChange,
  open,
  run,
}: CarouselDialogProps) {
  const editorStore = useEditorStoreApi();

  const generate = async (config: CarouselGeneratorConfig) => {
    const notReady = await textNotReadyReason();
    if (notReady) {
      toast.error(notReady);
      return;
    }
    onOpenChange(false);
    const failure = "Failed to generate carousel. Check console for details.";
    await run("Generating carousel with AI...", failure, async () => {
      try {
        const count = await generateCarousel(editorStore, config);
        return `Generated ${count} slides!`;
      } catch (error) {
        console.error("Carousel generation failed:", error);
        throw new Error(failure, { cause: error });
      }
    });
  };

  return (
    <CarouselGeneratorDialog
      currentCanvasContext={open ? canvasContext(editorStore) : undefined}
      onGenerate={generate}
      onOpenChange={onOpenChange}
      open={open}
    />
  );
}
