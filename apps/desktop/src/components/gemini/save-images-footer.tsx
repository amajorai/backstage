// Saving the generated pictures: to the gallery, or as layers of the open image.
import { Button } from "@repo/ui/button";
import {
  DropDrawer,
  DropDrawerContent,
  DropDrawerItem,
  DropDrawerTrigger,
} from "@repo/ui/dropdrawer";
import { toast } from "@yusufceng1z/ding-react";
import { ImagePlus, Layers } from "lucide-react";
import type { GeneratedImage } from "@/lib/image-generation";
import { success as playSuccess } from "@/lib/sounds";

interface SaveImagesFooterProps {
  images: GeneratedImage[];
  onSaveAsImage: (dataUrl: string) => void | Promise<void>;
  onSaveAsLayer?: (dataUrl: string) => void;
  onSaved: () => void;
  selectedIndices: ReadonlySet<number>;
}

const countOf = ({ length }: GeneratedImage[]): string =>
  `${length} image${length === 1 ? "" : "s"}`;

export function SaveImagesFooter({
  images,
  onSaveAsImage,
  onSaveAsLayer,
  onSaved,
  selectedIndices,
}: SaveImagesFooterProps) {
  const selected = images.filter((_, i) => selectedIndices.has(i));

  const saveToGallery = async (chosen: GeneratedImage[]) => {
    playSuccess();
    try {
      await Promise.all(chosen.map((image) => onSaveAsImage(image.url)));
      toast.success(`Saved ${countOf(chosen)} to gallery`);
      onSaved();
    } catch (err) {
      console.error("Failed to save images to gallery:", err);
      toast.error("Failed to save images to gallery");
    }
  };

  const saveAsLayers = (chosen: GeneratedImage[]) => {
    playSuccess();
    for (const image of chosen) {
      onSaveAsLayer?.(image.url);
    }
    toast.success(`Saved ${countOf(chosen)} as layers`);
    onSaved();
  };

  const choices = [
    {
      chosen: selected,
      label: `Save Selected (${selected.length})`,
      variant: "ghost",
    },
    {
      chosen: images,
      label: `Save All (${images.length})`,
      variant: "default",
    },
  ] as const;

  return (
    <div className="flex shrink-0 items-center justify-end gap-2 bg-background px-4 py-3">
      {choices.map(({ chosen, label, variant }) =>
        onSaveAsLayer ? (
          <DropDrawer key={variant}>
            <DropDrawerTrigger asChild>
              <Button
                disabled={chosen.length === 0}
                size="sm"
                variant={variant}
              >
                {label}
              </Button>
            </DropDrawerTrigger>
            <DropDrawerContent align="end">
              <DropDrawerItem onClick={() => saveAsLayers(chosen)}>
                <Layers className="mr-2 size-4" />
                Save as Layers
              </DropDrawerItem>
              <DropDrawerItem onClick={() => saveToGallery(chosen)}>
                <ImagePlus className="mr-2 size-4" />
                Save to Gallery
              </DropDrawerItem>
            </DropDrawerContent>
          </DropDrawer>
        ) : (
          <Button
            disabled={chosen.length === 0}
            key={variant}
            onClick={() => saveToGallery(chosen)}
            size="sm"
            variant={variant}
          >
            {label}
          </Button>
        )
      )}
    </div>
  );
}
