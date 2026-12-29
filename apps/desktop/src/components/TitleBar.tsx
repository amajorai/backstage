import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@repo/ui/tooltip";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { useElementFit } from "@/hooks/use-element-fit";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { BackstageMark } from "./backstage-mark";
import { getCurrentSeason, SEASONS, SnowfallBackground } from "./snow-flakes";
import { titleBarFit } from "./title-bar-fit";

interface TitleBarProps {
  title?: ReactNode;
  actions?: ReactNode;
  center?: ReactNode;
  showIcon?: boolean;
  className?: string;
}

export function TitleBar({
  title,
  actions,
  center,
  showIcon = true,
  className,
}: TitleBarProps) {
  const { seasonalEffectsEnabled, previewSeasonTheme } = useAppSettingsStore();
  const [bounceKey, setBounceKey] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);
  const fit = useElementFit(barRef, titleBarFit, 1256);
  const isTight = Boolean(center) && (fit === "tight" || fit === "stacked");
  const isMac = /Mac/.test(navigator.userAgent);

  const activeSeason = previewSeasonTheme
    ? SEASONS.find((s) => s.id === previewSeasonTheme)
    : seasonalEffectsEnabled
      ? getCurrentSeason()
      : null;

  const handleLogoClick = () => {
    sounds.click();
    setBounceKey((k) => k + 1);
  };

  return (
    <TooltipProvider>
      <style>{`
        @keyframes logo-bounce {
          0%   { transform: scale(1); }
          25%  { transform: scale(1.2); }
          50%  { transform: scale(0.9); }
          75%  { transform: scale(1.1); }
          90%  { transform: scale(0.97); }
          100% { transform: scale(1); }
        }
        .logo-bounce {
          animation: logo-bounce 0.5s cubic-bezier(0.36, 0.07, 0.19, 0.97);
        }
      `}</style>
      <div
        className={cn(
          // One pill tall, with the same 8px above (4px here, 4px under the
          // tab bar) as the page leaves below it between its panels.
          "group/title-bar relative mt-1 flex min-h-10 shrink-0 select-none items-center justify-between gap-2",
          center && fit === "stacked" && "flex-wrap",
          className
        )}
        data-tight={isTight ? "" : undefined}
        ref={barRef}
      >
        <div className="absolute inset-0 z-0" data-tauri-drag-region />

        {activeSeason && (
          <SnowfallBackground
            className="pointer-events-none h-[50px]"
            color={activeSeason.color}
            count={30}
            emoji={activeSeason.emoji}
            fadeBottom={true}
            maxOpacity={1}
            maxSize={activeSeason.maxSize ?? 30}
            minOpacity={0}
            minSize={activeSeason.minSize ?? 1}
            speed={1}
            wind={true}
            zIndex={50}
          />
        )}

        {/* With a middle, the title is the first to give way: the three share
            the row, so they never lie over each other. In two rows the title
            cuts its name short before the actions would wrap. The columns are
            not positioned, so the free space in them still drags the window. */}
        <div
          className={cn(
            "flex",
            center && "min-w-56 shrink-[100]",
            center &&
              (fit === "centered" || fit === "stacked") &&
              "flex-[1_1_0%]"
          )}
        >
          <div className="bs-over-drag relative flex min-w-0 items-center gap-3">
            {showIcon && !isMac && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    className="flex items-center justify-center outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    onClick={handleLogoClick}
                  >
                    <BackstageMark
                      className={cn(
                        "transition-opacity hover:opacity-85 active:opacity-60",
                        bounceKey > 0 && "logo-bounce"
                      )}
                      key={bounceKey}
                      size={18}
                    />
                  </button>
                </TooltipTrigger>
                <TooltipContent align="start" side="bottom">
                  <p className="font-bold text-[10px]">Backstage</p>
                </TooltipContent>
              </Tooltip>
            )}
            {title && (
              <div className="bs-island bs-island-pill flex h-10 min-w-0 items-center px-2">
                {title}
              </div>
            )}
          </div>
        </div>

        {center && (
          <div
            className={cn(
              "flex min-w-0 justify-center",
              fit === "stacked" && "order-last basis-full"
            )}
          >
            <div className="bs-island bs-island-pill bs-over-drag relative flex h-10 min-w-0 items-center px-3">
              {center}
            </div>
          </div>
        )}

        <div
          className={cn(
            "flex shrink-0 justify-end",
            center && fit === "centered" && "flex-[1_0_0%]"
          )}
        >
          <div
            className={cn(
              "bs-over-drag relative flex items-center gap-2",
              actions && "bs-island bs-island-pill h-10 px-1.5"
            )}
          >
            {actions}
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
