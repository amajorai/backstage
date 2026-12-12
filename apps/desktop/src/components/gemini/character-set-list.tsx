import { Checkbox } from "@repo/ui/checkbox";
import { useCallback, useEffect, useState } from "react";
import {
  LightboxTrigger,
  MediaLightbox,
  type MediaLightboxItem,
} from "@/components/shared/media-lightbox";
import { dialogClose, dialogOpen, select } from "@/lib/sounds";

interface CharacterSetImage {
  id: string;
  name: string;
}

interface CharacterSetListProps {
  images: readonly CharacterSetImage[];
  selectedIds: ReadonlySet<string>;
  onToggle: (id: string, selected: boolean) => void;
  loadPreview: (id: string) => Promise<string | null>;
}

/**
 * The images of a character set in the reference picker: a checkbox and a
 * small preview each. The previews open full screen as one group, so the
 * arrows (or a swipe) move through the whole set.
 */
export function CharacterSetList({
  images,
  selectedIds,
  onToggle,
  loadPreview,
}: CharacterSetListProps) {
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const handlePreview = useCallback((id: string, url: string) => {
    setPreviews((prev) => (prev[id] === url ? prev : { ...prev, [id]: url }));
  }, []);

  const items: MediaLightboxItem[] = images.flatMap((image) => {
    const src = previews[image.id];
    return src ? [{ alt: image.name, id: image.id, src }] : [];
  });

  return (
    <MediaLightbox
      items={items}
      label="Character set images"
      onOpenChange={(open) => (open ? dialogOpen() : dialogClose())}
    >
      <div className="max-h-32 overflow-y-auto">
        {images.map((image) => (
          <CharacterSetThumb
            id={image.id}
            isSelected={selectedIds.has(image.id)}
            key={image.id}
            loadPreview={loadPreview}
            name={image.name}
            onPreview={handlePreview}
            onToggle={onToggle}
            preview={previews[image.id] ?? null}
          />
        ))}
      </div>
    </MediaLightbox>
  );
}

interface CharacterSetThumbProps {
  id: string;
  name: string;
  isSelected: boolean;
  preview: string | null;
  onToggle: (id: string, selected: boolean) => void;
  onPreview: (id: string, url: string) => void;
  loadPreview: (id: string) => Promise<string | null>;
}

/** One image of the set: a checkbox, and its preview as a viewer trigger. */
function CharacterSetThumb({
  id,
  name,
  isSelected,
  preview,
  onToggle,
  onPreview,
  loadPreview,
}: CharacterSetThumbProps) {
  useEffect(() => {
    let cancelled = false;
    loadPreview(id).then((url) => {
      if (!cancelled && url) {
        onPreview(id, url);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [id, loadPreview, onPreview]);

  return (
    <div className="flex items-center gap-2 rounded px-1 py-0.5 text-xs hover:bg-muted/50">
      <Checkbox
        aria-label={`${isSelected ? "Exclude" : "Include"} ${name}`}
        checked={isSelected}
        onCheckedChange={(checked) => {
          select();
          onToggle(id, checked === true);
        }}
      />
      {preview ? (
        <LightboxTrigger
          className="flex min-w-0 flex-1 cursor-zoom-in items-center gap-2 rounded text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          itemId={id}
          title={`Preview ${name}`}
        >
          {({ imageRef }) => (
            <>
              {/* biome-ignore lint/performance/noImgElement: a local gallery image, in a Vite app with no image optimiser. */}
              <img
                alt=""
                className="size-5 shrink-0 rounded object-cover"
                draggable={false}
                height={20}
                ref={imageRef}
                src={preview}
                width={20}
              />
              <span className="truncate">{name}</span>
            </>
          )}
        </LightboxTrigger>
      ) : (
        <span className="min-w-0 flex-1 truncate" title={name}>
          {name}
        </span>
      )}
    </div>
  );
}
