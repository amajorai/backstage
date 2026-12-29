// biome-ignore-all lint/style/useFilenamingConvention: the shared components are PascalCase files; renaming this one pulls its importers into an unrelated change
import { Button } from "@repo/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import type { ComponentProps, ReactNode } from "react";
import { click as playClick, delete_ as playDelete } from "@/lib/sounds";

type TooltipButtonProps = Omit<ComponentProps<typeof Button>, "onClick"> & {
  tooltip: ReactNode;
  onClick: () => void;
  /** Sound played before `onClick`: the click sound, or the delete sound for destructive actions. */
  sound?: "click" | "delete";
};

/** A toolbar button with a tooltip that plays the app's click (or delete) sound. */
export function TooltipButton({
  tooltip,
  onClick,
  sound = "click",
  ...buttonProps
}: TooltipButtonProps) {
  // An icon has no text, so its tooltip is also its name for screen readers.
  const iconLabel =
    typeof tooltip === "string" && buttonProps.size?.startsWith("icon")
      ? tooltip
      : undefined;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          aria-label={iconLabel}
          {...buttonProps}
          onClick={() => {
            if (sound === "delete") {
              playDelete();
            } else {
              playClick();
            }
            onClick();
          }}
        />
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}
