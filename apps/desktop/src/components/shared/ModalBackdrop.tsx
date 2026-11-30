import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const overlayTones = {
  /** Plain dark overlay, for pickers opened above the editor. */
  dim: "z-60 bg-black/60",
  /** Darker blurred overlay above every other layer. */
  blur: "z-[1100] bg-black/80 backdrop-blur-sm",
} as const;

type ModalBackdropProps = {
  onClose: () => void;
  tone: keyof typeof overlayTones;
  /** Classes of the centered panel (size, layout). */
  className: string;
  children: ReactNode;
};

/**
 * Full-screen overlay with a centered panel. Clicking the overlay or pressing
 * Escape closes it; clicks inside the panel do not.
 */
export function ModalBackdrop({
  onClose,
  tone,
  className,
  children,
}: ModalBackdropProps) {
  return (
    <div
      className={cn(
        "fixed inset-0 flex items-center justify-center",
        overlayTones[tone]
      )}
      onClick={onClose}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        className={cn("rounded-xl border border-border bg-card", className)}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={() => {}}
      >
        {children}
      </div>
    </div>
  );
}
