import { Button } from "@repo/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import type { ComponentProps, ReactNode } from "react";
import * as sounds from "@/lib/sounds";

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
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          {...buttonProps}
          onClick={() => {
            if (sound === "delete") {
              sounds.delete_();
            } else {
              sounds.click();
            }
            onClick();
          }}
        />
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}
