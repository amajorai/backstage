import {
  createHandle,
  Backdrop as LightboxBackdrop,
  Caption as LightboxCaption,
  Close as LightboxClose,
  Content as LightboxContent,
  Counter as LightboxCounter,
  Item as LightboxItem,
  Media as LightboxMedia,
  Next as LightboxNext,
  Portal as LightboxPortal,
  Previous as LightboxPrevious,
  Root as LightboxRoot,
  Slide as LightboxSlide,
  Slides as LightboxSlides,
  Zoom as LightboxZoom,
  ZoomIn as LightboxZoomIn,
  ZoomOut as LightboxZoomOut,
  Trigger,
} from "@ramka/react/lightbox";
import {
  IconChevronLeft,
  IconChevronRight,
  IconMinus,
  IconPlus,
  IconX,
} from "@tabler/icons-react";
import { type ReactNode, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { useOutsideClose } from "./outside-close";

/** The button that opens a MediaLightbox on one of its items. */
export const LightboxTrigger = Trigger;

/**
 * The app's one full-screen image viewer, built on ramka
 * (https://ramka.dev). Wrap the thumbnails in it and give each one a
 * `LightboxTrigger` whose `itemId` is an item's `id`: a click (or Enter)
 * opens that image, arrows and swipes move through the rest, Escape, a click
 * beside the image or a pull down closes it, and pinch, double click or +/-
 * zoom.
 */
export interface MediaLightboxItem {
  /** Stable id: the `itemId` of the Trigger that opens it. */
  id: string;
  /** The full-size image (https, data: or blob: URL). */
  src: string;
  /** Alt text, shown as the caption too. */
  alt: string;
}

interface MediaLightboxProps {
  items: readonly MediaLightboxItem[];
  /** The viewer's accessible name, such as "Attached images". */
  label: string;
  /** The page content, with a `LightboxTrigger` for each item. */
  children: ReactNode;
  /** Called as the viewer opens (true) and starts to close (false). */
  onOpenChange?: (open: boolean) => void;
}

const control =
  "pointer-events-auto inline-flex size-10 items-center justify-center rounded-full bg-background/80 text-foreground shadow-sm ring-1 ring-foreground/10 backdrop-blur-md transition-[background-color,opacity] hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30";

/**
 * Below the title bar: the window buttons stay above every layer (z 1001),
 * so the window can still be minimised and closed.
 */
const belowTitleBar = "top-[calc(var(--bs-header-height,2.75rem)+0.5rem)]";

/** Hidden while the image is pulled down to close, so only it moves. */
const chrome =
  "pointer-events-none absolute z-10 flex items-center gap-2 transition-opacity duration-200 group-data-[pull-dismissing]:opacity-0 group-data-[pulling]:opacity-0";

export function MediaLightbox({
  items,
  label,
  children,
  onOpenChange,
}: MediaLightboxProps) {
  const many = items.length > 1;
  const [handle] = useState(() => createHandle());
  const outsideClose = useOutsideClose(handle);
  return (
    <LightboxRoot handle={handle} onOpenChange={onOpenChange}>
      {children}
      <LightboxPortal>
        <LightboxBackdrop
          // Drops the header controls under it, as a dialog overlay does (index.css).
          className="fixed inset-0 z-[100] bg-background/95 opacity-[calc(1-var(--lightbox-pull-progress,0)*0.7)] backdrop-blur-sm transition-opacity duration-[var(--lightbox-pull-snap-duration,300ms)] data-[pulling]:transition-none"
          data-slot="lightbox-backdrop"
        />
        <LightboxContent
          aria-label={label}
          className="group fixed inset-0 z-[100] flex flex-col overflow-hidden text-foreground outline-none"
          {...outsideClose}
        >
          <LightboxSlides
            aria-label={label}
            aria-roledescription="carousel"
            className="min-h-0 w-full flex-1"
          >
            {items.map((item, index) => (
              <LightboxSlide
                className="h-full min-w-full flex-[0_0_100%] px-3 pt-[calc(var(--bs-header-height,2.75rem)+3.5rem)] pb-14 sm:px-16 sm:pb-16"
                key={item.id}
              >
                <LightboxItem
                  aria-label={`${index + 1} of ${items.length}`}
                  aria-roledescription="slide"
                  caption={item.alt}
                  className="size-full"
                  index={index}
                  itemId={item.id}
                >
                  <LightboxZoom className="size-full">
                    <SizedMedia item={item} />
                  </LightboxZoom>
                </LightboxItem>
              </LightboxSlide>
            ))}
          </LightboxSlides>

          <div className={cn(chrome, belowTitleBar, "right-3")}>
            <LightboxZoomOut aria-label="Zoom out" className={control}>
              <IconMinus aria-hidden="true" className="size-5" />
            </LightboxZoomOut>
            <LightboxZoomIn aria-label="Zoom in" className={control}>
              <IconPlus aria-hidden="true" className="size-5" />
            </LightboxZoomIn>
            <LightboxClose aria-label="Close (Esc)" className={control}>
              <IconX aria-hidden="true" className="size-5" />
            </LightboxClose>
          </div>

          {many && (
            <>
              <div className={cn(chrome, "top-1/2 left-3 -translate-y-1/2")}>
                <LightboxPrevious
                  aria-label="Previous image"
                  className={control}
                >
                  <IconChevronLeft aria-hidden="true" className="size-5" />
                </LightboxPrevious>
              </div>
              <div className={cn(chrome, "top-1/2 right-3 -translate-y-1/2")}>
                <LightboxNext aria-label="Next image" className={control}>
                  <IconChevronRight aria-hidden="true" className="size-5" />
                </LightboxNext>
              </div>
            </>
          )}

          <div
            className={cn(
              chrome,
              "inset-x-3 bottom-3 justify-center text-center text-sm"
            )}
          >
            {many && (
              <LightboxCounter className="shrink-0 rounded-full bg-background/80 px-2.5 py-1 font-medium text-xs tabular-nums ring-1 ring-foreground/10 backdrop-blur-md" />
            )}
            <LightboxCaption className="min-w-0 truncate text-muted-foreground" />
          </div>
        </LightboxContent>
      </LightboxPortal>
    </LightboxRoot>
  );
}

/**
 * Media sized to the image's own aspect, so the open morph lands on the
 * picture and not on the empty space around it. The size is read from the
 * image itself; the thumbnail has usually loaded it already.
 */
function SizedMedia({ item }: { item: MediaLightboxItem }) {
  const size = useNaturalSize(item.src);
  return (
    <LightboxMedia height={size?.height} width={size?.width}>
      {/* biome-ignore lint/performance/noImgElement: a local or generated image, in a Vite app with no image optimiser. */}
      <img
        alt={item.alt}
        className="select-none object-contain"
        draggable={false}
        height={size?.height}
        src={item.src}
        width={size?.width}
      />
    </LightboxMedia>
  );
}

function useNaturalSize(src: string) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    null
  );
  useEffect(() => {
    let current = true;
    const image = new Image();
    image.onload = () => {
      if (current && image.naturalWidth > 0) {
        setSize({ width: image.naturalWidth, height: image.naturalHeight });
      }
    };
    image.src = src;
    return () => {
      current = false;
    };
  }, [src]);
  return size;
}
