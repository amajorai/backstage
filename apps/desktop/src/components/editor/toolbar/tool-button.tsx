// One round button of the editor toolbar, with its hint to the right.
import { Button, buttonVariants } from "@repo/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { click as playClick } from "@/lib/sounds";

interface ToolButtonProps {
  hint: string;
  icon: LucideIcon;
  isActive?: boolean;
  label?: string;
  onClick: () => void;
}

/** A tool that is always available. */
export function ToolButton({
  hint,
  icon: Icon,
  isActive = false,
  label,
  onClick,
}: ToolButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        aria-label={label}
        className={buttonVariants({
          size: "icon-sm",
          variant: isActive ? "secondary" : "ghost",
        })}
        onClick={() => {
          playClick();
          onClick();
        }}
      >
        <Icon className="size-4" />
      </TooltipTrigger>
      <TooltipContent side="right">{hint}</TooltipContent>
    </Tooltip>
  );
}

/** Keeps the hint working around a control that can be switched off. */
export function GatedTool({
  children,
  hint,
  isEnabled,
}: {
  children: ReactNode;
  hint: string;
  isEnabled: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={isEnabled ? undefined : "pointer-events-none opacity-40"}
        >
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent side="right">{hint}</TooltipContent>
    </Tooltip>
  );
}

/** A tool that needs something first, such as a selected image layer. */
export function GatedToolButton({
  hint,
  icon: Icon,
  isActive = false,
  isEnabled,
  keepsHint = false,
  label,
  onClick,
  playSound = playClick,
}: ToolButtonProps & {
  isEnabled: boolean;
  /** Shows the hint even while the tool is switched off. */
  keepsHint?: boolean;
  playSound?: () => void;
}) {
  return (
    <GatedTool hint={hint} isEnabled={isEnabled || keepsHint}>
      <Button
        aria-label={label}
        disabled={!isEnabled}
        onClick={() => {
          playSound();
          onClick();
        }}
        size="icon-sm"
        variant={isActive ? "secondary" : "ghost"}
      >
        <Icon className="size-4" />
      </Button>
    </GatedTool>
  );
}
