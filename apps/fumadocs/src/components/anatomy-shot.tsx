"use client";

import {
  createHandle,
  Backdrop as LightboxBackdrop,
  Caption as LightboxCaption,
  Close as LightboxClose,
  Content as LightboxContent,
  Item as LightboxItem,
  Media as LightboxMedia,
  Portal as LightboxPortal,
  Root as LightboxRoot,
  Slide as LightboxSlide,
  Slides as LightboxSlides,
  Trigger as LightboxTrigger,
  Zoom as LightboxZoom,
  ZoomIn as LightboxZoomIn,
  ZoomOut as LightboxZoomOut,
} from "@ramka/react/lightbox";
import { Minus, Plus, X } from "lucide-react";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { useOutsideClose } from "./outside-close";

/** True while the page shows the dark theme (fumadocs puts `dark` on <html>). */
function subscribeTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributeFilter: ["class"],
    attributes: true,
  });
  return () => observer.disconnect();
}

const isDark = () => document.documentElement.classList.contains("dark");

function useDarkTheme() {
  return useSyncExternalStore(subscribeTheme, isDark, () => false);
}

const control =
  "pointer-events-auto inline-flex size-10 items-center justify-center rounded-full border border-fd-border bg-fd-background/85 text-fd-foreground shadow-sm backdrop-blur-md transition-colors hover:bg-fd-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-ring disabled:pointer-events-none disabled:opacity-30";

/**
 * The anatomy screenshot. Clicking it (or Enter on it) opens the shot full
 * screen in ramka (https://ramka.dev), in the theme the page shows: pinch,
 * double click or +/- zoom in, and Escape, a click beside the shot or a pull
 * down close.
 */
export function AnatomyShot({
  alt,
  children,
  dark,
  height,
  light,
  width,
}: {
  alt: string;
  /** The numbered pins drawn over the shot. */
  children: ReactNode;
  dark: string;
  height: number;
  light: string;
  width: number;
}) {
  const darkTheme = useDarkTheme();
  const src = darkTheme ? dark : light;
  const [handle] = useState(() => createHandle());
  const outsideClose = useOutsideClose(handle);
  return (
    <LightboxRoot handle={handle}>
      <LightboxTrigger
        aria-label="View the screenshot full screen"
        className="bs-anatomy-shot"
        itemId="anatomy"
      >
        {({ imageRef }) => (
          <>
            {/* biome-ignore lint/performance/noImgElement: a static screenshot in /public, sized by its own width and height */}
            <img
              alt={alt}
              className="dark:hidden"
              height={height}
              loading="lazy"
              ref={darkTheme ? undefined : imageRef}
              src={light}
              width={width}
            />
            {/* biome-ignore lint/performance/noImgElement: as above */}
            <img
              alt={alt}
              className="hidden dark:block"
              height={height}
              loading="lazy"
              ref={darkTheme ? imageRef : undefined}
              src={dark}
              width={width}
            />
            {children}
          </>
        )}
      </LightboxTrigger>
      <LightboxPortal>
        <LightboxBackdrop className="fixed inset-0 z-[100] bg-fd-background/95 opacity-[calc(1-var(--lightbox-pull-progress,0)*0.7)] backdrop-blur-sm transition-opacity duration-[var(--lightbox-pull-snap-duration,300ms)] data-[pulling]:transition-none" />
        <LightboxContent
          aria-label="Screenshot"
          className="group fixed inset-0 z-[100] flex flex-col overflow-hidden text-fd-foreground outline-none"
          {...outsideClose}
        >
          <LightboxSlides
            aria-label="Screenshot"
            aria-roledescription="carousel"
            className="min-h-0 w-full flex-1"
          >
            <LightboxSlide className="h-full min-w-full flex-[0_0_100%] px-3 pt-16 pb-14 sm:px-16 sm:pb-16">
              <LightboxItem
                aria-label="1 of 1"
                aria-roledescription="slide"
                caption={alt}
                className="size-full"
                index={0}
                itemId="anatomy"
              >
                <LightboxZoom className="size-full">
                  <LightboxMedia height={height} width={width}>
                    {/* biome-ignore lint/performance/noImgElement: as above */}
                    <img
                      alt={alt}
                      className="m-0 select-none rounded-lg object-contain"
                      draggable={false}
                      height={height}
                      src={src}
                      width={width}
                    />
                  </LightboxMedia>
                </LightboxZoom>
              </LightboxItem>
            </LightboxSlide>
          </LightboxSlides>
          <div className="pointer-events-none absolute top-3 right-3 z-10 flex gap-2 transition-opacity duration-200 group-data-[pull-dismissing]:opacity-0 group-data-[pulling]:opacity-0">
            <LightboxZoomOut aria-label="Zoom out" className={control}>
              <Minus aria-hidden="true" className="size-5" />
            </LightboxZoomOut>
            <LightboxZoomIn aria-label="Zoom in" className={control}>
              <Plus aria-hidden="true" className="size-5" />
            </LightboxZoomIn>
            <LightboxClose aria-label="Close (Esc)" className={control}>
              <X aria-hidden="true" className="size-5" />
            </LightboxClose>
          </div>
          <LightboxCaption className="pointer-events-none absolute inset-x-4 bottom-3 z-10 mx-auto line-clamp-2 w-fit text-center text-fd-muted-foreground text-sm transition-opacity duration-200 group-data-[pull-dismissing]:opacity-0 group-data-[pulling]:opacity-0" />
        </LightboxContent>
      </LightboxPortal>
    </LightboxRoot>
  );
}
